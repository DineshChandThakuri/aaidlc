import fs from 'fs-extra'
import { Command } from 'commander'
import inquirer from 'inquirer'
import chalk from 'chalk'
import { loadConfig } from '../../core/config-loader.js'
import { logger } from '../../core/logger.js'
import { printWorkflowHint } from '../../core/next-steps.js'
import { LEVEL_DESCRIPTIONS } from '../../types/attribution.types.js'
import { AAID_VERSION } from '../../core/version.js'
import * as git from '../../core/git.js'
import { summarisePr, prLabel, type PrData } from '../../core/pr/pr-summary.js'
import { renderPrSection, upsertPrSection } from '../../core/pr/pr-body.js'
import { adapterFor, comparePageUrl } from '../../core/pr/host-adapter.js'

// ---------------------------------------------------------------------------
// `aaid pr` — open a pull request carrying branch-level AI attribution.
//
// This layer exists because commit trailers do not always survive the merge: a
// repository that squash-merges using only the PR title discards the commit
// bodies, and every trailer with them. The body block and labels are written
// where that setting cannot reach.
// ---------------------------------------------------------------------------

interface PrOptions {
  base?: string
  title?: string
  bodyFile?: string
  draft?: boolean
  update?: boolean
  push?: boolean
  labels?: boolean       // commander sets false for --no-labels
  dryRun?: boolean
  yes?: boolean
}

function renderSummary(data: PrData, base: string, head: string): void {
  process.stdout.write(`\n  ${chalk.bold('Branch')}  ${chalk.cyan(head)} ${chalk.dim('→')} ${chalk.cyan(base)}\n`)
  process.stdout.write(`\n  ${chalk.bold('Attribution')}\n\n`)
  process.stdout.write(
    `    ${chalk.cyan('level')}     ${data.level}  ${chalk.dim(`— ${LEVEL_DESCRIPTIONS[data.level]}`)}\n`
  )

  const parts = Object.entries(data.commits.byLevel)
    .sort(([, a], [, b]) => b - a)
    .map(([level, n]) => `${n} ${level}`)
  if (parts.length > 0) {
    process.stdout.write(`    ${chalk.cyan('commits')}   ${data.commits.total} total — ${parts.join(', ')}\n`)
  } else {
    process.stdout.write(`    ${chalk.cyan('commits')}   ${data.commits.total} total\n`)
  }
  if (data.commits.unattributed > 0) {
    process.stdout.write(`    ${chalk.dim(`          ${data.commits.unattributed} carry no attribution`)}\n`)
  }
  if (data.agents.length > 0)  process.stdout.write(`    ${chalk.cyan('agents')}    ${data.agents.join(', ')}\n`)
  if (data.stories.length > 0) process.stdout.write(`    ${chalk.cyan('stories')}   ${data.stories.join(', ')}\n`)

  const gates = Object.entries(data.gates)
  if (gates.length > 0) {
    process.stdout.write(`    ${chalk.cyan('gates')}     ${gates.map(([k, v]) => `${k}=${v}`).join(' · ')}\n`)
  }
  process.stdout.write(`    ${chalk.cyan('changes')}   +${data.insertions} −${data.deletions}\n`)
}

/** Prints the body and a create-request link when no host CLI can do it for us. */
function printFallback(
  hostLabel: string,
  noun: string,
  installHint: string,
  body: string,
  compareUrl: string | null
): void {
  process.stdout.write(`\n  ${chalk.bold.yellow(`No CLI available for ${hostLabel}`)}\n`)
  process.stdout.write(`  ${chalk.dim(installHint)}\n`)
  if (compareUrl) {
    process.stdout.write(`\n  ${chalk.bold(`Open the ${noun} here:`)}\n    ${chalk.cyan(compareUrl)}\n`)
  }
  process.stdout.write(`\n  ${chalk.bold('Paste this into the description:')}\n`)
  process.stdout.write(`  ${chalk.dim('─'.repeat(58))}\n`)
  process.stdout.write(body.endsWith('\n') ? body : `${body}\n`)
  process.stdout.write(`  ${chalk.dim('─'.repeat(58))}\n\n`)
}

export function registerPrCommand(program: Command): void {
  program
    .command('pr')
    .description('Open a pull/merge request carrying branch-level AI-assistance attribution')
    .option('--base <branch>', 'Target branch (default: the repository default branch)')
    .option('--title <title>', 'Request title (default: derived from the branch commits)')
    .option('--body-file <path>', 'File whose contents become the description; attribution is appended')
    .option('--draft', 'Create as a draft')
    .option('--update', 'Update the existing request body instead of creating one')
    .option('--push', 'Push the branch first if it has no upstream')
    .option('--no-labels', 'Do not apply the aaid:<level> label')
    .option('--dry-run', 'Print the body and what would happen, then stop')
    .option('-y, --yes', 'Skip the confirmation prompt')
    .action(async (opts: PrOptions) => {
      try {
        const config = await loadConfig()
        const cwd = git.repoRoot(process.cwd()) ?? process.cwd()

        if (!git.isGitRepo(cwd)) {
          logger.error('Not a git repository.')
          process.exit(1)
        }

        const head = git.currentBranch(cwd)
        if (!head || head === 'HEAD') {
          logger.error('Detached HEAD — check out a branch before opening a request.')
          process.exit(1)
        }

        const base = opts.base ?? git.defaultBaseBranch(cwd)
        if (base === head) {
          logger.error(`Branch "${head}" is the target branch. Create a feature branch first.`)
          process.exit(1)
        }

        // ── Gather ───────────────────────────────────────────────────────────
        const commits = git.commitsInRange(cwd, base, 'HEAD')
        if (commits.length === 0) {
          logger.error(`No commits on "${head}" that are not already on "${base}".`)
          process.stdout.write(
            `  ${chalk.dim('Commit something first, or pass a different')} ${chalk.cyan('--base')}\n`
          )
          process.exit(1)
        }

        const data = summarisePr(commits, AAID_VERSION)
        renderSummary(data, base, head)

        // ── Body ─────────────────────────────────────────────────────────────
        const userBody = opts.bodyFile ? await fs.readFile(opts.bodyFile, 'utf8') : ''
        const body = opts.bodyFile
          ? upsertPrSection(userBody, data)
          : upsertPrSection(defaultBodyPreamble(commits), data)

        const title = opts.title ?? commits[commits.length - 1].subject

        // ── Host ─────────────────────────────────────────────────────────────
        const { host, remote } = git.detectHost(cwd)
        const adapter = adapterFor(host)
        const webUrl = git.remoteWebUrl(cwd)
        const compareUrl = webUrl ? comparePageUrl(host, webUrl, base, head) : null

        if (!adapter) {
          process.stdout.write(
            `\n  ${chalk.yellow('Unrecognised git host')}${remote ? chalk.dim(` (${remote})`) : ''}\n`
          )
          printFallback('this host', 'pull request', 'aaid supports GitHub, GitLab, Azure DevOps and Bitbucket', body, compareUrl)
          return
        }

        process.stdout.write(
          `\n  ${chalk.bold('Host')}    ${adapter.label} ${chalk.dim(`— ${adapter.requestNoun}`)}\n`
        )

        const labels = opts.labels === false || !adapter.supportsLabels ? [] : [prLabel(data.level)]
        if (labels.length > 0) {
          process.stdout.write(`  ${chalk.bold('Label')}   ${labels.join(', ')}\n`)
        } else if (!adapter.supportsLabels && opts.labels !== false) {
          process.stdout.write(
            `  ${chalk.dim(`Labels   not supported on ${adapter.label} — attribution lives in the description only`)}\n`
          )
        }

        if (opts.dryRun) {
          process.stdout.write(`\n  ${chalk.bold('Title')}   ${title}\n`)
          process.stdout.write(`\n  ${chalk.bold('Description')}\n`)
          process.stdout.write(`  ${chalk.dim('─'.repeat(58))}\n`)
          process.stdout.write(`${body}\n`)
          process.stdout.write(`  ${chalk.dim('─'.repeat(58))}\n`)
          process.stdout.write(`\n  ${chalk.dim('Dry run — nothing created.')}\n\n`)
          return
        }

        if (!adapter.isAvailable()) {
          printFallback(adapter.label, adapter.requestNoun, adapter.installHint, body, compareUrl)
          return
        }

        // ── Push ─────────────────────────────────────────────────────────────
        if (!git.hasUpstream(cwd)) {
          if (!opts.push) {
            logger.error(`Branch "${head}" has no upstream — the host cannot see it yet.`)
            process.stdout.write(
              `  ${chalk.dim('Re-run with')} ${chalk.cyan('--push')}${chalk.dim(', or push it yourself:')} ` +
              `${chalk.cyan(`git push -u origin ${head}`)}\n`
            )
            process.exit(1)
          }
          process.stdout.write(`\n  ${chalk.dim(`Pushing ${head}…`)}\n`)
          git.pushCurrentBranch(cwd)
        }

        // ── Consent ──────────────────────────────────────────────────────────
        // Creating a request is outward-facing: it notifies reviewers and, on a
        // client repo, is visible to the client. Always confirm unless told not to.
        if (!opts.yes) {
          if (process.stdin.isTTY !== true) {
            logger.error('Confirmation required but this is not an interactive terminal.')
            process.stdout.write(`  ${chalk.dim('Pass')} ${chalk.cyan('--yes')} ${chalk.dim('in CI.')}\n`)
            process.exit(1)
          }
          const { proceed } = await inquirer.prompt<{ proceed: boolean }>([{
            type: 'confirm',
            name: 'proceed',
            message: opts.update
              ? `Update the ${adapter.requestNoun} description for "${head}"?`
              : `Open a ${adapter.requestNoun}: "${title}"?`,
            default: true,
          }])
          if (!proceed) {
            process.stdout.write(`\n  ${chalk.dim('Cancelled. Nothing was created.')}\n\n`)
            return
          }
        }

        // ── Act ──────────────────────────────────────────────────────────────
        const result = opts.update
          ? adapter.updateBody(cwd, head, body)
          : adapter.create({ cwd, base, head, title, body, draft: opts.draft === true, labels })

        process.stdout.write('\n')
        logger.success(
          opts.update
            ? `${cap(adapter.requestNoun)} description updated`
            : `${cap(adapter.requestNoun)} created — ${data.level}`
        )
        if (result.url) process.stdout.write(`  ${chalk.cyan(result.url)}\n`)
        for (const note of result.notes) logger.warn(note)

        warnAboutSquash(config.project.name)
        printWorkflowHint('pr', { level: data.level, noun: adapter.requestNoun })
      } catch (err: unknown) {
        logger.error(err instanceof Error ? err.message : String(err))
        process.exit(1)
      }
    })
}

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/**
 * A short human preamble so the description is not only a machine block. Kept
 * deliberately plain: guessing at intent reads worse than saying nothing.
 */
function defaultBodyPreamble(commits: Array<{ subject: string }>): string {
  const lines = ['## Changes', '']
  for (const c of commits.slice().reverse()) lines.push(`- ${c.subject}`)
  return lines.join('\n')
}

/**
 * Said once per creation, because it is the failure mode that silently ruins the
 * dataset and nobody discovers it until the numbers look wrong months later.
 */
function warnAboutSquash(_projectName: string): void {
  process.stdout.write(
    `\n  ${chalk.dim('Note: if this repository squash-merges using only the PR title, commit')}\n` +
    `  ${chalk.dim('trailers are discarded at merge. The description block above survives,')}\n` +
    `  ${chalk.dim('but per-commit history will not.')}\n`
  )
}

/** Exported for the report layer and tests. */
export { renderPrSection }
