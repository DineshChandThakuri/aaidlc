import { execFileSync } from 'node:child_process'
import path from 'node:path'

/**
 * Thin, synchronous git wrapper.
 *
 * execFile (not exec) so nothing goes through a shell — filenames in a repo are
 * untrusted input and can contain spaces, quotes and shell metacharacters.
 */

export interface StagedFile {
  /** Repo-relative path as git reports it. */
  path: string
  /** Porcelain status letter: A added, M modified, D deleted, R renamed, C copied. */
  status: string
  insertions: number
  deletions: number
}

export type GitHost = 'github' | 'gitlab' | 'azure' | 'bitbucket' | 'unknown'

function git(args: string[], cwd: string): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 32 * 1024 * 1024,
  }).trimEnd()
}

/** Runs git, returning null instead of throwing (not a repo, no commits yet, …). */
function gitOrNull(args: string[], cwd: string): string | null {
  try {
    return git(args, cwd)
  } catch {
    return null
  }
}

export function isGitRepo(cwd: string): boolean {
  return gitOrNull(['rev-parse', '--is-inside-work-tree'], cwd) === 'true'
}

export function repoRoot(cwd: string): string | null {
  const root = gitOrNull(['rev-parse', '--show-toplevel'], cwd)
  return root ? path.normalize(root) : null
}

/** False before the first commit, where HEAD does not resolve. */
export function hasCommits(cwd: string): boolean {
  return gitOrNull(['rev-parse', '--verify', 'HEAD'], cwd) !== null
}

export function currentBranch(cwd: string): string | null {
  return gitOrNull(['rev-parse', '--abbrev-ref', 'HEAD'], cwd)
}

/** `-` means binary in numstat output. */
function toCount(value: string): number {
  const n = Number.parseInt(value, 10)
  return Number.isFinite(n) ? n : 0
}

/**
 * Files currently staged, with per-file line counts.
 *
 * name-status and numstat are read separately because numstat prints `-` for
 * binary files and omits the status letter, while name-status omits counts.
 */
export function stagedFiles(cwd: string): StagedFile[] {
  const diffArgs = ['diff', '--cached']

  const nameStatus = gitOrNull([...diffArgs, '--name-status', '-z'], cwd)
  if (nameStatus === null || nameStatus === '') return []

  // -z output: STATUS \0 PATH \0 …  (rename/copy adds a second path field)
  const fields = nameStatus.split('\0').filter(f => f !== '')
  const statuses = new Map<string, string>()
  for (let i = 0; i < fields.length; ) {
    const status = fields[i]
    if (status.startsWith('R') || status.startsWith('C')) {
      const newPath = fields[i + 2]
      if (newPath) statuses.set(newPath, status)
      i += 3
    } else {
      const filePath = fields[i + 1]
      if (filePath) statuses.set(filePath, status)
      i += 2
    }
  }

  const counts = new Map<string, { insertions: number; deletions: number }>()
  const numstat = gitOrNull([...diffArgs, '--numstat', '-z'], cwd)
  if (numstat) {
    const parts = numstat.split('\0').filter(p => p !== '')
    for (let i = 0; i < parts.length; ) {
      const cols = parts[i].split('\t')
      if (cols.length >= 3) {
        // Non-rename row: ins \t del \t path
        counts.set(cols[2], { insertions: toCount(cols[0]), deletions: toCount(cols[1]) })
        i += 1
      } else if (cols.length === 2) {
        // Rename row: ins \t del \t (empty) then OLD \0 NEW
        const newPath = parts[i + 2]
        if (newPath) {
          counts.set(newPath, { insertions: toCount(cols[0]), deletions: toCount(cols[1]) })
        }
        i += 3
      } else {
        i += 1
      }
    }
  }

  return [...statuses.entries()]
    .map(([filePath, status]) => ({
      path: filePath,
      status,
      insertions: counts.get(filePath)?.insertions ?? 0,
      deletions: counts.get(filePath)?.deletions ?? 0,
    }))
    .sort((a, b) => a.path.localeCompare(b.path))
}

/** Changed-but-unstaged and untracked files, shown so consent is informed. */
export function unstagedFiles(cwd: string): { modified: string[]; untracked: string[] } {
  const porcelain = gitOrNull(['status', '--porcelain=v1', '-z'], cwd)
  if (!porcelain) return { modified: [], untracked: [] }

  const modified: string[] = []
  const untracked: string[] = []
  for (const entry of porcelain.split('\0')) {
    if (entry.length < 4) continue
    const xy = entry.slice(0, 2)
    const filePath = entry.slice(3)
    if (xy === '??') untracked.push(filePath)
    else if (xy[1] !== ' ') modified.push(filePath) // worktree column dirty
  }
  return { modified, untracked }
}

export function stageAll(cwd: string): void {
  git(['add', '-A'], cwd)
}

export function stagePaths(paths: string[], cwd: string): void {
  if (paths.length === 0) return
  git(['add', '--', ...paths], cwd)
}

/** Commits an already-staged tree. `message` goes via argv, never through a shell. */
export function commit(message: string, cwd: string): string {
  git(['commit', '-m', message], cwd)
  return git(['rev-parse', 'HEAD'], cwd)
}

export function detectHost(cwd: string): { host: GitHost; remote: string | null } {
  const remote = gitOrNull(['remote', 'get-url', 'origin'], cwd)
  if (!remote) return { host: 'unknown', remote: null }

  const url = remote.toLowerCase()
  if (url.includes('github.com')) return { host: 'github', remote }
  if (url.includes('gitlab')) return { host: 'gitlab', remote }
  if (url.includes('dev.azure.com') || url.includes('visualstudio.com')) {
    return { host: 'azure', remote }
  }
  if (url.includes('bitbucket')) return { host: 'bitbucket', remote }
  return { host: 'unknown', remote }
}

export interface RawCommit {
  sha: string
  authorName: string
  authorEmail: string
  date: string
  subject: string
  level: string
  agents: string
  story: string
  /** Raw AAID-Gates trailer, e.g. "code-standards=pass,test-coverage=87". */
  gates: string
  insertions: number
  deletions: number
}

const FIELD = '\u001f'  // unit separator
const RECORD = '\u001e' // record separator

/**
 * Reads commits with their trailers already parsed by git.
 *
 * `%(trailers:key=…,valueonly)` means no regex scraping of commit bodies, which is
 * what makes reporting robust rather than brittle. Requires git 2.32+ (2021).
 */
export function logCommits(
  cwd: string,
  opts: { since?: string; until?: string; branch?: string } = {}
): RawCommit[] {
  if (!hasCommits(cwd)) return []

  const format = [
    '%H',
    '%an',
    '%ae',
    '%aI',
    '%s',
    '%(trailers:key=AAID-Level,valueonly,separator=%x2C)',
    '%(trailers:key=AAID-Agents,valueonly,separator=%x2C)',
    '%(trailers:key=AAID-Story,valueonly,separator=%x2C)',
    '%(trailers:key=AAID-Gates,valueonly,separator=%x2C)',
  ].join(FIELD)

  const args = ['log', `--format=${RECORD}${format}`, '--numstat', '--no-merges']
  if (opts.since) args.push(`--since=${opts.since}`)
  if (opts.until) args.push(`--until=${opts.until}`)
  if (opts.branch) args.push(opts.branch)

  const raw = gitOrNull(args, cwd)
  if (!raw) return []

  const commits: RawCommit[] = []
  for (const block of raw.split(RECORD)) {
    if (!block.trim()) continue

    const newlineIdx = block.indexOf('\n')
    const headerLine = newlineIdx === -1 ? block : block.slice(0, newlineIdx)
    const body = newlineIdx === -1 ? '' : block.slice(newlineIdx + 1)

    const f = headerLine.split(FIELD)
    if (f.length < 9) continue

    let insertions = 0
    let deletions = 0
    for (const line of body.split('\n')) {
      const cols = line.split('\t')
      if (cols.length < 3) continue
      insertions += toCount(cols[0])
      deletions += toCount(cols[1])
    }

    commits.push({
      sha: f[0],
      authorName: f[1],
      authorEmail: f[2],
      date: f[3],
      subject: f[4],
      level: f[5].trim(),
      agents: f[6].trim(),
      story: f[7].trim(),
      gates: f[8].trim(),
      insertions,
      deletions,
    })
  }
  return commits
}

// ---------------------------------------------------------------------------
// Branch / remote helpers for the PR layer
// ---------------------------------------------------------------------------

/**
 * The repository's default branch, as the remote reports it. Falls back through
 * the usual names — a fresh clone may have no origin/HEAD ref cached.
 */
export function defaultBaseBranch(cwd: string): string {
  const symbolic = gitOrNull(['symbolic-ref', 'refs/remotes/origin/HEAD', '--short'], cwd)
  if (symbolic) return symbolic.replace(/^origin\//, '')

  for (const candidate of ['main', 'master', 'develop', 'trunk']) {
    if (gitOrNull(['rev-parse', '--verify', `refs/remotes/origin/${candidate}`], cwd)) return candidate
    if (gitOrNull(['rev-parse', '--verify', `refs/heads/${candidate}`], cwd)) return candidate
  }
  return 'main'
}

/** True when the current branch has a configured upstream (i.e. has been pushed). */
export function hasUpstream(cwd: string): boolean {
  return gitOrNull(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'], cwd) !== null
}

/** Commits on `head` that are not on `base`. Empty when the range cannot be resolved. */
export function commitsInRange(cwd: string, base: string, head = 'HEAD'): RawCommit[] {
  // Prefer the remote-tracking base: the local copy may be stale or absent.
  const resolved = gitOrNull(['rev-parse', '--verify', `refs/remotes/origin/${base}`], cwd)
    ? `origin/${base}`
    : base
  if (!gitOrNull(['rev-parse', '--verify', resolved], cwd)) return []
  return logCommits(cwd, { branch: `${resolved}..${head}` })
}

export function pushCurrentBranch(cwd: string): void {
  const branch = currentBranch(cwd)
  if (!branch || branch === 'HEAD') throw new Error('Detached HEAD — check out a branch first.')
  git(['push', '--set-upstream', 'origin', branch], cwd)
}

/**
 * Converts an origin URL into a browsable https URL, so a fallback can still
 * offer a link when no host CLI is installed. Handles scp-style `git@host:owner/repo`
 * and Azure's `_git/` layout.
 */
export function remoteWebUrl(cwd: string): string | null {
  const remote = gitOrNull(['remote', 'get-url', 'origin'], cwd)
  if (!remote) return null

  let url = remote.trim().replace(/\.git$/, '')

  // scp-style: git@github.com:owner/repo
  const scp = /^[^@]+@([^:]+):(.+)$/.exec(url)
  if (scp) url = `https://${scp[1]}/${scp[2]}`

  // ssh:// and git:// both map onto https
  url = url.replace(/^ssh:\/\/[^@]*@?/, 'https://').replace(/^git:\/\//, 'https://')

  // Azure DevOps SSH remotes use a v3 path that is not the web path: the repo
  // sits under a literal `_git` segment, and the host differs from the ssh host.
  //   git@ssh.dev.azure.com:v3/org/project/repo
  //     → https://dev.azure.com/org/project/_git/repo
  const azureV3 = /^https:\/\/(?:ssh\.)?dev\.azure\.com\/v3\/([^/]+)\/([^/]+)\/(.+)$/.exec(url)
  if (azureV3) {
    const [, org, project, repo] = azureV3
    return `https://dev.azure.com/${org}/${project}/_git/${repo}`
  }

  //   org@vs-ssh.visualstudio.com:v3/org/project/repo
  //     → https://org.visualstudio.com/project/_git/repo
  const legacyAzure = /^https:\/\/vs-ssh\.visualstudio\.com\/v3\/([^/]+)\/([^/]+)\/(.+)$/.exec(url)
  if (legacyAzure) {
    const [, org, project, repo] = legacyAzure
    return `https://${org}.visualstudio.com/${project}/_git/${repo}`
  }

  return url.startsWith('http') ? url : null
}
