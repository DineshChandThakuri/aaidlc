import { execFileSync } from 'node:child_process'
import type { GitHost } from '../git.js'
import { redactAll } from '../secret-utils.js'

/**
 * Per-host pull-request adapters.
 *
 * Trailers are host-agnostic; only PR creation differs. Each adapter shells out
 * to the host's own CLI so aaid never handles a host token itself — auth stays
 * wherever the user already configured it.
 */

export interface CreatePrInput {
  cwd: string
  base: string
  head: string
  title: string
  body: string
  draft: boolean
  labels: string[]
}

export interface PrResult {
  /** URL of the created or updated PR, when the host CLI reports one. */
  url?: string
  /** Warnings worth surfacing — e.g. labels unsupported on this host. */
  notes: string[]
}

export interface HostAdapter {
  host: GitHost
  /** Display name, and the vocabulary the host actually uses. */
  label: string
  /** GitLab calls them merge requests; using "PR" there marks the tool as a tourist. */
  requestNoun: string
  /** The CLI this adapter drives. */
  cli: string
  /** How to install it, shown when it is missing. */
  installHint: string
  /** True when the host supports labels/tags on a request. */
  supportsLabels: boolean
  isAvailable(): boolean
  create(input: CreatePrInput): PrResult
  /** Updates the body of the request for the current branch. */
  updateBody(cwd: string, head: string, body: string): PrResult
}

// ---------------------------------------------------------------------------
// Shared exec helpers
// ---------------------------------------------------------------------------

function run(cmd: string, args: string[], cwd: string): string {
  try {
    return execFileSync(cmd, args, {
      cwd,
      encoding: 'utf8',
      windowsHide: true,
      // stdin inherited so a host CLI can prompt for auth if its token expired.
      stdio: ['inherit', 'pipe', 'pipe'],
      maxBuffer: 8 * 1024 * 1024,
    }).trim()
  } catch (err: unknown) {
    const parts: string[] = []
    if (err instanceof Error) parts.push(err.message)
    const stderr = (err as { stderr?: string | Buffer })?.stderr
    if (stderr) parts.push(String(stderr).trim())
    throw new Error(redactAll(parts.filter(Boolean).join(' — ')) || `${cmd} failed`)
  }
}

function exists(cmd: string, args: string[] = ['--version']): boolean {
  try {
    execFileSync(cmd, args, { stdio: 'ignore', windowsHide: true, timeout: 10_000 })
    return true
  } catch {
    return false
  }
}

/** Pulls the first URL out of a CLI's output — they all print one on success. */
function firstUrl(output: string): string | undefined {
  return /https?:\/\/\S+/.exec(output)?.[0]
}

// ---------------------------------------------------------------------------
// GitHub — gh
// ---------------------------------------------------------------------------

const github: HostAdapter = {
  host: 'github',
  label: 'GitHub',
  requestNoun: 'pull request',
  cli: 'gh',
  installHint: 'https://cli.github.com  (then `gh auth login`)',
  supportsLabels: true,

  isAvailable: () => exists('gh'),

  create({ cwd, base, head, title, body, draft, labels }) {
    const args = ['pr', 'create', '--base', base, '--head', head, '--title', title, '--body', body]
    if (draft) args.push('--draft')
    for (const label of labels) args.push('--label', label)

    let output: string
    try {
      output = run('gh', args, cwd)
    } catch (err) {
      // A label that does not exist yet is a common, recoverable failure: gh
      // rejects the whole call rather than creating the label.
      const message = err instanceof Error ? err.message : String(err)
      if (labels.length > 0 && /label/i.test(message)) {
        const retry = run(
          'gh',
          ['pr', 'create', '--base', base, '--head', head, '--title', title, '--body', body,
            ...(draft ? ['--draft'] : [])],
          cwd
        )
        return {
          url: firstUrl(retry),
          notes: [
            `Labels not applied — ${labels.join(', ')} do not exist in this repository. ` +
            `Create them once with: gh label create "${labels[0]}"`,
          ],
        }
      }
      throw err
    }

    return { url: firstUrl(output), notes: [] }
  },

  updateBody(cwd, head, body) {
    const output = run('gh', ['pr', 'edit', head, '--body', body], cwd)
    return { url: firstUrl(output), notes: [] }
  },
}

// ---------------------------------------------------------------------------
// GitLab — glab
// ---------------------------------------------------------------------------

const gitlab: HostAdapter = {
  host: 'gitlab',
  label: 'GitLab',
  requestNoun: 'merge request',
  cli: 'glab',
  installHint: 'https://gitlab.com/gitlab-org/cli  (then `glab auth login`)',
  supportsLabels: true,

  isAvailable: () => exists('glab'),

  create({ cwd, base, head, title, body, draft, labels }) {
    const args = [
      'mr', 'create',
      '--target-branch', base,
      '--source-branch', head,
      '--title', title,
      '--description', body,
      '--yes',   // glab is interactive by default
    ]
    if (draft) args.push('--draft')
    if (labels.length > 0) args.push('--label', labels.join(','))

    return { url: firstUrl(run('glab', args, cwd)), notes: [] }
  },

  updateBody(cwd, _head, body) {
    const output = run('glab', ['mr', 'update', '--description', body], cwd)
    return { url: firstUrl(output), notes: [] }
  },
}

// ---------------------------------------------------------------------------
// Azure DevOps — az repos
// ---------------------------------------------------------------------------

const azure: HostAdapter = {
  host: 'azure',
  label: 'Azure DevOps',
  requestNoun: 'pull request',
  cli: 'az',
  installHint: 'https://aka.ms/azure-cli  (then `az extension add --name azure-devops`)',
  supportsLabels: true,   // "tags" in Azure's vocabulary

  isAvailable: () => exists('az', ['version']),

  create({ cwd, base, head, title, body, draft, labels }) {
    const args = [
      'repos', 'pr', 'create',
      '--source-branch', head,
      '--target-branch', base,
      '--title', title,
      '--description', body,
      '--output', 'json',
    ]
    if (draft) args.push('--draft', 'true')
    if (labels.length > 0) args.push('--labels', ...labels)

    const output = run('az', args, cwd)

    // az returns JSON; dig out the web URL rather than the API one.
    try {
      const pr = JSON.parse(output) as { pullRequestId?: number; repository?: { webUrl?: string } }
      if (pr.repository?.webUrl && pr.pullRequestId) {
        return { url: `${pr.repository.webUrl}/pullrequest/${pr.pullRequestId}`, notes: [] }
      }
    } catch {
      // fall through to a plain URL scrape
    }
    return { url: firstUrl(output), notes: [] }
  },

  updateBody(cwd, _head, body) {
    // az needs the PR id, which requires a lookup first.
    const listed = run(
      'az',
      ['repos', 'pr', 'list', '--status', 'active', '--output', 'json'],
      cwd
    )
    let id: number | undefined
    try {
      const prs = JSON.parse(listed) as Array<{ pullRequestId?: number; sourceRefName?: string }>
      const branch = run('git', ['rev-parse', '--abbrev-ref', 'HEAD'], cwd)
      id = prs.find(p => p.sourceRefName?.endsWith(`/${branch}`))?.pullRequestId
    } catch {
      id = undefined
    }
    if (!id) {
      return { notes: ['Could not find an active pull request for this branch to update.'] }
    }

    const output = run(
      'az',
      ['repos', 'pr', 'update', '--id', String(id), '--description', body, '--output', 'json'],
      cwd
    )
    return { url: firstUrl(output), notes: [] }
  },
}

// ---------------------------------------------------------------------------
// Bitbucket — no first-party CLI
// ---------------------------------------------------------------------------

/**
 * Bitbucket ships no official CLI and has no PR labels at all, so there is
 * nothing honest to drive here. The command falls back to printing the body and
 * a create-PR link; pretending otherwise would fail at the worst moment.
 */
const bitbucket: HostAdapter = {
  host: 'bitbucket',
  label: 'Bitbucket',
  requestNoun: 'pull request',
  cli: '(none)',
  installHint: 'Bitbucket has no official CLI — create the request in the browser',
  supportsLabels: false,

  isAvailable: () => false,

  create() {
    throw new Error('Bitbucket has no supported CLI for creating pull requests.')
  },

  updateBody() {
    throw new Error('Bitbucket has no supported CLI for updating pull requests.')
  },
}

const ADAPTERS: HostAdapter[] = [github, gitlab, azure, bitbucket]

export function adapterFor(host: GitHost): HostAdapter | null {
  return ADAPTERS.find(a => a.host === host) ?? null
}

/** Builds the host's "open a new request" web URL, for the fallback path. */
export function comparePageUrl(
  host: GitHost,
  webUrl: string,
  base: string,
  head: string
): string | null {
  switch (host) {
    case 'github':
      return `${webUrl}/compare/${base}...${head}?expand=1`
    case 'gitlab':
      return `${webUrl}/-/merge_requests/new?merge_request[source_branch]=${encodeURIComponent(head)}` +
             `&merge_request[target_branch]=${encodeURIComponent(base)}`
    case 'azure':
      return `${webUrl}/pullrequestcreate?sourceRef=${encodeURIComponent(head)}` +
             `&targetRef=${encodeURIComponent(base)}`
    case 'bitbucket':
      return `${webUrl}/pull-requests/new?source=${encodeURIComponent(head)}` +
             `&dest=${encodeURIComponent(base)}`
    default:
      return null
  }
}
