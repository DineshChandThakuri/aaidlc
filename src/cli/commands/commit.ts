import fs from 'fs-extra'
import { Command } from 'commander'
import inquirer from 'inquirer'
import chalk from 'chalk'
import { loadConfig, getConfigDir } from '../../core/config-loader.js'
import { StateCoordinator } from '../../core/state-coordinator.js'
import { logger } from '../../core/logger.js'
import { printWorkflowHint } from '../../core/next-steps.js'
import { scanStaged, isBlocking, type ScanFinding } from '../../core/staged-scan.js'
import { detectAttribution, buildTrailers, appendTrailers } from '../../core/attribution.js'
import { readAgentWrites, ledgerRoot } from '../../core/agent-writes.js'
import { installAgentHook } from '../../core/agent-hook.js'
import { ASSISTANCE_LEVELS, LEVEL_DESCRIPTIONS, isAssistanceLevel } from '../../types/attribution.types.js'
import type { AssistanceLevel, Attribution } from '../../types/attribution.types.js'
import * as git from '../../core/git.js'
import { AAID_VERSION } from '../../core/version.js'
import { installAttributionHook } from '../../core/attribution-hook.js'

// ---------------------------------------------------------------------------
// `aaid commit` — stage with consent, then commit with attribution trailers.
//
// Consent covers STAGING, not labelling: deciding what enters a commit is a
// human decision and is always confirmed. Recording that an agent touched those
// files is an observation, and is what the prepare-commit-msg hook does silently
// for plain `git commit`. See docs/adr/ADR-001-ai-assistance-attribution.md.
// ---------------------------------------------------------------------------

const STATUS_LABEL: Record<string, string> = {
  A: 'added', M: 'modified', D: 'deleted', R: 'renamed', C: 'copied', T: 'typechange',
}

function renderStaged(files: git.StagedFile[]): void {
  const width = Math.min(60, Math.max(...files.map(f => f.path.length), 10))

  process.stdout.write(`\n  ${chalk.bold('Changes to be committed')} ${chalk.dim(`(${files.length})`)}\n\n`)
  for (const f of files) {
    const label = STATUS_LABEL[f.status[0]] ?? f.status
    const churn = f.insertions || f.deletions
      ? chalk.dim(`  +${f.insertions} -${f.deletions}`)
      : chalk.dim('  (binary)')
    const colour = f.status.startsWith('D') ? chalk.red : f.status.startsWith('A') ? chalk.green : chalk.yellow
    process.stdout.write(`    ${colour(label.padEnd(11))} ${f.path.padEnd(width)}${churn}\n`)
  }

  const ins = files.reduce((s, f) => s + f.insertions, 0)
  const del = files.reduce((s, f) => s + f.deletions, 0)
  process.stdout.write(`\n    ${chalk.dim(`${files.length} file(s), +${ins} −${del}`)}\n`)
}

function renderExcluded(cwd: string, staged: git.StagedFile[]): void {
  const { modified, untracked } = git.unstagedFiles(cwd)
  const stagedSet = new Set(staged.map(f => f.path))
  const leftModified = modified.filter(p => !stagedSet.has(p))
  const leftUntracked = untracked.filter(p => !stagedSet.has(p))
  if (leftModified.length === 0 && leftUntracked.length === 0) return

  process.stdout.write(`\n  ${chalk.dim('Not included:')}\n`)
  for (const p of leftModified.slice(0, 10)) process.stdout.write(chalk.dim(`    modified    ${p}\n`))
  for (const p of leftUntracked.slice(0, 10)) process.stdout.write(chalk.dim(`    untracked   ${p}\n`))
  const hidden = leftModified.length + leftUntracked.length - Math.min(leftModified.length, 10) - Math.min(leftUntracked.length, 10)
  if (hidden > 0) process.stdout.write(chalk.dim(`    …and ${hidden} more\n`))
}

function renderFindings(findings: ScanFinding[]): boolean {
  if (findings.length === 0) return false
  const blocking = findings.some(isBlocking)

  process.stdout.write(
    `\n  ${blocking ? chalk.bold.red('⚠  Possible secrets in the staged set') : chalk.bold.yellow('⚠  Worth a look')}\n\n`
  )
  for (const f of findings) {
    process.stdout.write(`    ${chalk.red(f.file)}\n      ${chalk.dim(f.detail)}\n`)
  }
  if (blocking) {
    process.stdout.write(
      `\n    ${chalk.dim('Commits are permanent. Unstage with')} ${chalk.cyan('git restore --staged <file>')}` +
      `${chalk.dim(' and add it to .gitignore.')}\n`
    )
  }
  return blocking
}

function renderAttribution(attr: Attribution): void {
  process.stdout.write(`\n  ${chalk.bold('Attribution')}\n\n`)
  process.stdout.write(`    ${chalk.cyan('level')}    ${attr.level}  ${chalk.dim(`— ${LEVEL_DESCRIPTIONS[attr.level]}`)}\n`)
  if (attr.agents.length > 0) process.stdout.write(`    ${chalk.cyan('agents')}   ${attr.agents.join(', ')}\n`)
  if (attr.chatSources && attr.chatSources.length > 0) {
    const files = attr.chatFiles ?? []
    const count = files.length
    process.stdout.write(
      `    ${chalk.cyan('via')}      ${attr.chatSources.join(', ')}` +
      `  ${chalk.dim(`— ${count} staged file${count !== 1 ? 's' : ''} written by the agent`)}\n`
    )
    // Naming them is what lets someone split the commit instead of accepting a
    // level that covers hand-written work sitting alongside agent output.
    for (const f of files.slice(0, 5)) process.stdout.write(chalk.dim(`             ${f}\n`))
    if (files.length > 5) process.stdout.write(chalk.dim(`             …and ${files.length - 5} more\n`))
  }
  if (attr.storyId) process.stdout.write(`    ${chalk.cyan('story')}    ${attr.storyId}\n`)
  const gates = Object.entries(attr.gates)
  if (gates.length > 0) {
    process.stdout.write(`    ${chalk.cyan('gates')}    ${gates.map(([k, v]) => `${k}=${v}`).join(' · ')}\n`)
  }
}

/**
 * Resolves attribution for the currently staged set. Shared by `aaid commit` and
 * the prepare-commit-msg hook path so both stamp identically.
 */
export async function attributionForStaged(
  cwd: string,
  declaredLevel?: AssistanceLevel
): Promise<Attribution> {
  const coordinator = new StateCoordinator(cwd)
  let state = null
  try {
    state = await coordinator.load()
  } catch {
    state = null // unreadable state must never block a commit
  }

  const headDate = git.hasCommits(cwd)
    ? git.logCommits(cwd, {})[0]?.date
    : undefined

  // Chat-mode evidence. Read failures return [] rather than throwing, for the
  // same reason state does: a missing ledger must never block a commit.
  //
  // Resolved against the config directory, not `cwd`. In a polyrepo workspace
  // `cwd` is the service repo while the ledger sits at the workspace root, and
  // reading the wrong one reports agent-written commits as `human`.
  const agentWrites = await readAgentWrites(ledgerRoot(cwd, getConfigDir()))

  return detectAttribution({
    state,
    stagedPaths: git.stagedFiles(cwd).map(f => f.path),
    headCommitDate: headDate,
    version: AAID_VERSION,
    declaredLevel,
    agentWrites,
  })
}

export function registerCommitCommand(program: Command): void {
  program
    .command('commit')
    .description('Review and stage changes with consent, then commit with AI-assistance attribution')
    .option('-m, --message <message>', 'Commit message (prompted for when omitted)')
    .option('-a, --all', 'Stage every change in the working tree, after showing you the list')
    .option('--level <level>', `Declare the assistance level (${ASSISTANCE_LEVELS.join(' | ')})`)
    .option('-y, --yes', 'Skip the confirmation prompt (for scripts; still refuses on secret findings)')
    .option('--dry-run', 'Show what would be committed and the trailers, then stop')
    .action(async (opts: {
      message?: string
      all?: boolean
      level?: string
      yes?: boolean
      dryRun?: boolean
    }) => {
      try {
        const config = await loadConfig()
        const cwd = git.repoRoot(process.cwd()) ?? process.cwd()

        if (!git.isGitRepo(cwd)) {
          logger.error('Not a git repository. Run `git init` first.')
          process.exit(1)
        }

        if (opts.level && !isAssistanceLevel(opts.level)) {
          logger.error(
            `Unknown level "${opts.level}". Valid: ${ASSISTANCE_LEVELS.join(' | ')}`
          )
          process.exit(1)
        }

        // ── Stage ────────────────────────────────────────────────────────────
        if (opts.all) {
          const { modified, untracked } = git.unstagedFiles(cwd)
          const pending = [...modified, ...untracked]
          if (pending.length > 0) {
            process.stdout.write(`\n  ${chalk.bold('Will stage')} ${chalk.dim(`(${pending.length})`)}\n\n`)
            for (const p of pending.slice(0, 40)) process.stdout.write(`    ${p}\n`)
            if (pending.length > 40) process.stdout.write(chalk.dim(`    …and ${pending.length - 40} more\n`))
          }
          git.stageAll(cwd)
        }

        const staged = git.stagedFiles(cwd)
        if (staged.length === 0) {
          logger.warn('Nothing staged.')
          process.stdout.write(
            `  ${chalk.dim('Stage files with')} ${chalk.cyan('git add <file>')}` +
            `${chalk.dim(', or re-run with')} ${chalk.cyan('aaid commit --all')}\n`
          )
          process.exit(1)
        }

        renderStaged(staged)
        renderExcluded(cwd, staged)

        // ── Safety scan ──────────────────────────────────────────────────────
        const findings = await scanStaged(staged, cwd)
        const hasBlocking = renderFindings(findings)

        // ── Attribution ──────────────────────────────────────────────────────
        const attr = await attributionForStaged(cwd, opts.level as AssistanceLevel | undefined)
        renderAttribution(attr)

        const trailers = buildTrailers(attr, {
          coauthor: config.attribution?.coauthor,
          coauthorDomain: config.attribution?.coauthor_domain,
        })

        if (opts.dryRun) {
          process.stdout.write(`\n  ${chalk.bold('Trailers')}\n\n`)
          for (const t of trailers) process.stdout.write(`    ${chalk.dim(t)}\n`)
          process.stdout.write(`\n  ${chalk.dim('Dry run — nothing committed.')}\n\n`)
          return
        }

        // ── Consent ──────────────────────────────────────────────────────────
        const interactive = process.stdin.isTTY === true

        if (hasBlocking && opts.yes) {
          logger.error('Refusing to commit: possible credentials in the staged set.')
          process.stdout.write(`  ${chalk.dim('--yes does not override a secret finding. Unstage the file(s) above.')}\n`)
          process.exit(1)
        }

        if (!opts.yes) {
          if (!interactive) {
            logger.error('Confirmation required but this is not an interactive terminal.')
            process.stdout.write(`  ${chalk.dim('Pass')} ${chalk.cyan('--yes')} ${chalk.dim('to commit without a prompt.')}\n`)
            process.exit(1)
          }

          const { proceed } = await inquirer.prompt<{ proceed: boolean }>([{
            type: 'confirm',
            name: 'proceed',
            message: hasBlocking
              ? 'Commit anyway, despite the findings above?'
              : 'Commit these changes?',
            default: !hasBlocking,
          }])

          if (!proceed) {
            process.stdout.write(`\n  ${chalk.dim('Cancelled. Nothing was committed; your staging is untouched.')}\n\n`)
            return
          }
        }

        // ── Message ──────────────────────────────────────────────────────────
        let message = opts.message?.trim()
        if (!message) {
          if (!interactive) {
            logger.error('No commit message. Pass -m "<message>".')
            process.exit(1)
          }
          const answer = await inquirer.prompt<{ message: string }>([{
            type: 'input',
            name: 'message',
            message: 'Commit message:',
            validate: (v: string) => v.trim().length > 0 || 'A message is required',
          }])
          message = answer.message.trim()
        }

        // ── Commit ───────────────────────────────────────────────────────────
        // The hook would stamp these too; doing it here keeps `aaid commit`
        // working in repos where the hook was never installed. appendTrailers is
        // idempotent, so the hook seeing them already present is a no-op.
        const full = config.attribution?.enabled === false
          ? message
          : appendTrailers(message, trailers)

        const sha = git.commit(full, cwd)

        process.stdout.write('\n')
        logger.success(`Committed ${sha.slice(0, 7)} — ${attr.level}`)
        printWorkflowHint('commit', { level: attr.level, sha: sha.slice(0, 7) })
      } catch (err: unknown) {
        logger.error(err instanceof Error ? err.message : String(err))
        process.exit(1)
      }
    })
}

// ---------------------------------------------------------------------------
// `aaid attribute` — used by the prepare-commit-msg hook. NEVER prompts.
// ---------------------------------------------------------------------------

export function registerAttributeCommand(program: Command): void {
  program
    .command('attribute')
    .description('Stamp AI-assistance trailers into a commit message file (used by the git hook)')
    .option('--message-file <path>', 'Commit message file to rewrite in place')
    .option('--dry-run', 'Print the trailers that would be added, and stop')
    .option('--install-hook', 'Install the prepare-commit-msg hook in this project')
    .action(async (opts: { messageFile?: string; dryRun?: boolean; installHook?: boolean }) => {
      // Adopting attribution in a project that predates it, without re-running init.
      if (opts.installHook) {
        try {
          const root = git.repoRoot(process.cwd()) ?? process.cwd()
          const config = await loadConfig().catch(() => null)
          const installed = await installAttributionHook(
            root,
            config?.workspace ? config.apps : undefined
          )
          if (installed === 0) {
            logger.error('No git repository found here, so there was nowhere to install the hook.')
            process.exit(1)
          }
          logger.success(
            installed > 1
              ? `Commit attribution installed in ${installed} service repos`
              : 'Commit attribution installed (.git/hooks/prepare-commit-msg)'
          )

          // The chat-mode hook rides along: without it the git-hook path can
          // never report `agent-assisted`, since it has no way to declare one.
          const agentHook = await installAgentHook(root)
          if (agentHook === 'installed') {
            logger.success('Chat attribution installed (.claude/settings.json PostToolUse)')
          } else if (agentHook === 'already-present') {
            logger.info('Chat attribution already configured in .claude/settings.json')
          } else if (agentHook === 'unparseable') {
            logger.warn('.claude/settings.json could not be parsed — left untouched.')
            process.stdout.write(
              `  ${chalk.dim('Add this hook by hand to record chat edits:')}\n` +
              `  ${chalk.cyan('"hooks": { "PostToolUse": [{ "matcher": "Edit|Write|MultiEdit", ')}` +
              `${chalk.cyan('"hooks": [{ "type": "command", "command": "aaid note-write" }] }] }')}\n`
            )
          }

          process.stdout.write(
            `  ${chalk.dim('Every commit from now on carries an')} ${chalk.cyan('AAID-Level')} ` +
            `${chalk.dim('trailer. Check with')} ${chalk.cyan('git log -1 --format=%B')}\n`
          )
        } catch (err: unknown) {
          logger.error(err instanceof Error ? err.message : String(err))
          process.exit(1)
        }
        return
      }

      // This runs inside `git commit`. It must never fail the commit and must
      // never prompt: prepare-commit-msg has no TTY under GUI clients, IDE git
      // panels or scripted commits, where a prompt would hang or crash.
      try {
        const cwd = git.repoRoot(process.cwd()) ?? process.cwd()
        const config = await loadConfig().catch(() => null)
        if (config?.attribution?.enabled === false) return

        const attr = await attributionForStaged(cwd)
        const trailers = buildTrailers(attr, {
          coauthor: config?.attribution?.coauthor,
          coauthorDomain: config?.attribution?.coauthor_domain,
        })

        if (opts.dryRun || !opts.messageFile) {
          for (const t of trailers) process.stdout.write(`${t}\n`)
          return
        }

        const original = await fs.readFile(opts.messageFile, 'utf8')
        const stamped = appendTrailers(original, trailers)
        if (stamped !== original) {
          await fs.writeFile(opts.messageFile, stamped, 'utf8')
        }

        const summary = attr.agents.length > 0
          ? `${attr.level} (${attr.agents.join(', ')})`
          : attr.level
        process.stderr.write(`  aaid  attributed: ${summary}\n`)
      } catch {
        // Swallow everything. A failure to label must not block a commit.
      }
    })
}
