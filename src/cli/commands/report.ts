import path from 'node:path'
import fs from 'fs-extra'
import { Command } from 'commander'
import inquirer from 'inquirer'
import chalk from 'chalk'
import { loadConfig, getConfigDir } from '../../core/config-loader.js'
import { StateCoordinator } from '../../core/state-coordinator.js'
import { logger } from '../../core/logger.js'
import { printWorkflowHint } from '../../core/next-steps.js'
import * as git from '../../core/git.js'
import {
  buildAiUsageReport,
  renderAiUsageMarkdown,
  renderAiUsageCsv,
  type GroupBy,
  type ContributorIdentity,
} from '../../core/reports/ai-usage.report.js'
import { buildGatesReport, renderGatesMarkdown } from '../../core/reports/gates.report.js'
import {
  buildSprintReport, renderSprintMarkdown,
  buildBacklogReport, renderBacklogMarkdown,
  buildVelocityReport, renderVelocityMarkdown,
  buildFlowReport, renderFlowMarkdown,
  VELOCITY_MIN_SPRINTS,
} from '../../core/reports/tracking.reports.js'
import { buildContributorsReport, renderContributorsMarkdown } from '../../core/reports/contributors.report.js'
import { buildExecReport, renderExecMarkdown } from '../../core/reports/exec.report.js'
import { resolveRepoSources, type RepoSource } from '../../core/reports/sources.js'
import type { AaidConfig } from '../../types/config.types.js'

// ---------------------------------------------------------------------------
// `aaid report` — mechanical projections of state.json and git log.
//
// No model call, no API key: every report here is deterministic and CI-safe.
// Bare `aaid report` opens a picker that also shows the direct command, so users
// graduate from the menu to muscle memory.
// ---------------------------------------------------------------------------

interface ReportDef {
  id: string
  title: string
  description: string
  /** The direct command, shown in the menu so it can be learned and scripted. */
  command: string
}

/**
 * Only reports that actually exist are listed. Naming an unregistered command in
 * a menu is worse than omitting it — the user types it and gets an error.
 */
const REPORTS: ReportDef[] = [
  {
    id: 'ai-usage',
    title: 'AI usage',
    description: 'Assistance levels, volume and gate-pass correlation from commit trailers',
    command: 'aaid report ai-usage --since 90d',
  },
  {
    id: 'gates',
    title: 'Gate health',
    description: 'Latest result per gate, plus the bypass audit trail',
    command: 'aaid report gates',
  },
  {
    id: 'exec',
    title: 'Status summary',
    description: 'One page for a steering meeting — scope, sprint, quality, AI, risks',
    command: 'aaid report exec',
  },
  {
    id: 'sprint',
    title: 'Sprint',
    description: 'Active sprint: goal, stories by status, points burned, blockers',
    command: 'aaid report sprint',
  },
  {
    id: 'backlog',
    title: 'Backlog',
    description: 'Stories by epic, with unestimated work called out',
    command: 'aaid report backlog',
  },
  {
    id: 'velocity',
    title: 'Velocity',
    description: 'Delivered points per completed sprint, and the trend',
    command: 'aaid report velocity',
  },
  {
    id: 'flow',
    title: 'Flow',
    description: 'Story cycle time — median, 85th percentile, and what is in flight',
    command: 'aaid report flow',
  },
  {
    id: 'contributors',
    title: 'Contributors',
    description: 'Commit activity joined to AI attribution (aggregate unless opted in)',
    command: 'aaid report contributors',
  },
]

const DEFAULT_FORMAT = 'md'

/** Accepts git-style windows (`90d`, `3.weeks`, `2026-01-01`) and passes them through. */
function normaliseSince(value?: string): string | undefined {
  if (!value) return undefined
  const v = value.trim()
  // `90d` is friendlier than git's `90.days`, so translate the shorthand.
  const shorthand = /^(\d+)\s*([dwmy])$/i.exec(v)
  if (shorthand) {
    const unit = { d: 'days', w: 'weeks', m: 'months', y: 'years' }[shorthand[2].toLowerCase()]
    return `${shorthand[1]}.${unit}`
  }
  return v
}

function reportsDir(projectRoot: string): string {
  return path.join(projectRoot, 'aaid_artifacts', 'reports')
}

/**
 * Date in the filename rather than inside the document, so re-running on the same
 * day overwrites instead of churning a timestamp line in every diff.
 */
function outputPath(projectRoot: string, id: string, ext: string): string {
  const today = new Date().toISOString().slice(0, 10)
  return path.join(reportsDir(projectRoot), `${id}-${today}.${ext}`)
}

async function writeReport(
  projectRoot: string,
  id: string,
  ext: string,
  content: string
): Promise<string> {
  const target = outputPath(projectRoot, id, ext)
  await fs.outputFile(target, content, 'utf8')
  return target
}

function printMenu(): void {
  process.stdout.write(`\n  ${chalk.bold.cyan('Reports')}\n`)
  process.stdout.write(`  ${chalk.dim('─'.repeat(58))}\n\n`)
  for (const r of REPORTS) {
    process.stdout.write(`  ${chalk.bold(r.title)}\n`)
    process.stdout.write(`    ${chalk.dim(r.description)}\n`)
    process.stdout.write(`    ${chalk.cyan(r.command)}\n\n`)
  }
  process.stdout.write(
    `  ${chalk.dim('Time-scope any report with')} ${chalk.cyan('--since 30d')} ${chalk.dim('/')} ` +
    `${chalk.cyan('--since 2026-01-01')} ${chalk.dim('and')} ${chalk.cyan('--until')}.\n`
  )
  process.stdout.write(
    `  ${chalk.dim('Output lands in')} ${chalk.cyan('aaid_artifacts/reports/')}${chalk.dim('; add')} ` +
    `${chalk.cyan('--stdout')} ${chalk.dim('to print instead.')}\n\n`
  )
}

// ---------------------------------------------------------------------------
// Runners
// ---------------------------------------------------------------------------

interface CommonOpts {
  since?: string
  until?: string
  format?: string
  stdout?: boolean
  app?: string
}

/**
 * Repositories for a git-derived report, or a clean exit explaining why there are
 * none. Centralised so `ai-usage`, `contributors` and `exec` cannot disagree
 * about what "this project" means.
 */
function sourcesFor(config: AaidConfig, cwd: string, app?: string): RepoSource[] {
  try {
    return resolveRepoSources(config, { app, cwd, configDir: getConfigDir() })
  } catch (err: unknown) {
    logger.error(err instanceof Error ? err.message : String(err))
    process.exit(1)
  }
}

async function runAiUsage(opts: CommonOpts & { groupBy?: string }): Promise<void> {
  const config = await loadConfig()
  const projectRoot = process.cwd()
  const cwd = git.repoRoot(projectRoot) ?? projectRoot

  const sources = sourcesFor(config, projectRoot, opts.app)

  const identity = (config.reports?.contributor_identity ?? 'aggregate') as ContributorIdentity
  const groupBy = (opts.groupBy ?? 'level') as GroupBy

  if (groupBy === 'author' && identity === 'aggregate') {
    logger.error('Grouping by author requires opting in to contributor identity.')
    process.stdout.write(
      `\n  ${chalk.dim('In aaid.config.yaml:')}\n\n` +
      `    ${chalk.cyan('reports:')}\n` +
      `      ${chalk.cyan('contributor_identity: pseudonymous')}   ${chalk.dim('# distribution without names')}\n` +
      `      ${chalk.dim('# or: named')}                        ${chalk.dim('# names people')}\n\n` +
      `  ${chalk.dim('Aggregate is the default deliberately: per-developer AI metrics tend to')}\n` +
      `  ${chalk.dim('corrupt the data they draw from, and naming individuals can carry')}\n` +
      `  ${chalk.dim('works-council or GDPR obligations in EU engagements.')}\n\n`
    )
    process.exit(1)
  }

  const report = buildAiUsageReport(cwd, {
    since: normaliseSince(opts.since),
    until: opts.until,
    groupBy,
    identity,
    sources,
  })

  const format = (opts.format ?? DEFAULT_FORMAT).toLowerCase()
  const content =
    format === 'json' ? JSON.stringify(report, null, 2) + '\n'
    : format === 'csv' ? renderAiUsageCsv(report)
    : renderAiUsageMarkdown(report, config.project.name)

  if (opts.stdout) {
    process.stdout.write(content)
    return
  }

  const ext = format === 'json' ? 'json' : format === 'csv' ? 'csv' : 'md'
  const target = await writeReport(projectRoot, 'ai-usage', ext, content)

  // Terminal summary — the file is the deliverable, this is the glance.
  process.stdout.write(`\n  ${chalk.bold('AI usage')} ${chalk.dim(report.since ? `since ${report.since}` : 'all history')}\n\n`)
  if (report.totalCommits === 0) {
    process.stdout.write(`    ${chalk.dim('No commits in this window.')}\n\n`)
  } else {
    const width = Math.max(...report.groups.map(g => g.key.length), 8)
    for (const g of report.groups) {
      const gate = g.gated > 0 ? `${Math.round((g.gatePassed / g.gated) * 100)}%` : '—'
      process.stdout.write(
        `    ${g.key.padEnd(width)}  ${String(g.commits).padStart(5)} ${g.commits === 1 ? 'commit ' : 'commits'}  ` +
        `${String(g.insertions).padStart(7)} +  ${chalk.dim(`gate ${gate}`)}\n`
      )
    }
    process.stdout.write(
      `\n    ${chalk.bold(`${Math.round(report.assistedShare * 100)}%`)} ` +
      `${chalk.dim('of attributed commits were agent-authored or assisted')}\n`
    )
    if (report.unattributed > 0) {
      process.stdout.write(
        `    ${chalk.dim(`${report.unattributed} commit(s) carry no attribution and are excluded`)}\n`
      )
    }
  }

  logger.success(`Written to ${path.relative(projectRoot, target)}`)
  printWorkflowHint('report-ai-usage')
}

async function runGates(opts: CommonOpts): Promise<void> {
  const config = await loadConfig()
  const projectRoot = process.cwd()
  const coordinator = new StateCoordinator(projectRoot)
  const state = await coordinator.load()

  const report = buildGatesReport(state)
  const format = (opts.format ?? DEFAULT_FORMAT).toLowerCase()
  const content = format === 'json'
    ? JSON.stringify(report, null, 2) + '\n'
    : renderGatesMarkdown(report, config.project.name)

  if (opts.stdout) {
    process.stdout.write(content)
    return
  }

  const target = await writeReport(projectRoot, 'gates', format === 'json' ? 'json' : 'md', content)

  process.stdout.write(`\n  ${chalk.bold('Gate health')}\n\n`)
  if (report.rows.length === 0) {
    process.stdout.write(`    ${chalk.dim('No gate results recorded yet.')}\n\n`)
  } else {
    for (const r of report.rows) {
      const mark = r.passed ? chalk.green('pass') : chalk.red('fail')
      process.stdout.write(`    ${mark}  ${r.gate}${r.detail ? chalk.dim(`  — ${r.detail}`) : ''}\n`)
    }
    if (report.activeBypasses > 0) {
      process.stdout.write(
        `\n    ${chalk.yellow(`⚠ ${report.activeBypasses} active bypass(es)`)} ` +
        `${chalk.dim('— those gates are not being enforced')}\n`
      )
    }
  }
  process.stdout.write('\n')

  logger.success(`Written to ${path.relative(projectRoot, target)}`)
  printWorkflowHint('report-gates')
}

/**
 * The tracking-derived reports share a shape: load state, build, render, write,
 * print a one-glance summary. This keeps them to a line each rather than five
 * near-identical 30-line runners.
 */
async function runStateReport<T>(
  id: string,
  opts: CommonOpts,
  build: (state: Awaited<ReturnType<StateCoordinator['load']>> | null) => T,
  render: (report: T, projectName: string) => string,
  summarise: (report: T) => void
): Promise<void> {
  const config = await loadConfig()
  const projectRoot = process.cwd()
  const coordinator = new StateCoordinator(projectRoot)
  const state = await coordinator.load()

  const report = build(state)
  const format = (opts.format ?? DEFAULT_FORMAT).toLowerCase()
  const content = format === 'json'
    ? JSON.stringify(report, null, 2) + '\n'
    : render(report, config.project.name)

  if (opts.stdout) {
    process.stdout.write(content)
    return
  }

  const target = await writeReport(projectRoot, id, format === 'json' ? 'json' : 'md', content)
  summarise(report)
  logger.success(`Written to ${path.relative(projectRoot, target)}`)
  printWorkflowHint(`report-${id}`)
}

async function runSprint(opts: CommonOpts & { sprint?: string }): Promise<void> {
  await runStateReport(
    'sprint',
    opts,
    state => buildSprintReport(state, opts.sprint),
    renderSprintMarkdown,
    report => {
      process.stdout.write(`\n  ${chalk.bold('Sprint')}\n\n`)
      if (!report.sprint) {
        process.stdout.write(`    ${chalk.dim('No active sprint.')}\n`)
        if (report.available.length > 0) {
          process.stdout.write(
            `    ${chalk.dim('On record:')} ${report.available.join(', ')}` +
            `${chalk.dim(' — pick one with --sprint <id>')}\n`
          )
        }
        process.stdout.write('\n')
        return
      }
      const pct = report.pointsTotal > 0 ? Math.round((report.pointsDone / report.pointsTotal) * 100) : 0
      process.stdout.write(`    ${chalk.cyan(report.sprint.id)}  ${report.sprint.goal || ''}\n`)
      process.stdout.write(
        `    ${report.pointsDone}/${report.pointsTotal} points (${pct}%) · ` +
        `${report.stories.length} stor${report.stories.length === 1 ? 'y' : 'ies'}\n`
      )
      if (report.blocked.length > 0) {
        process.stdout.write(`    ${chalk.red(`${report.blocked.length} blocked`)}\n`)
      }
      if (report.daysRemaining !== null && report.daysRemaining < 0) {
        process.stdout.write(`    ${chalk.yellow(`${Math.abs(report.daysRemaining)} day(s) overdue`)}\n`)
      }
      process.stdout.write('\n')
    }
  )
}

async function runBacklog(opts: CommonOpts): Promise<void> {
  await runStateReport(
    'backlog',
    opts,
    buildBacklogReport,
    renderBacklogMarkdown,
    report => {
      process.stdout.write(`\n  ${chalk.bold('Backlog')}\n\n`)
      if (report.totalStories === 0) {
        process.stdout.write(`    ${chalk.dim('No stories tracked yet.')}\n\n`)
        return
      }
      process.stdout.write(
        `    ${report.totalStories} stories · ${report.epics.length} epic(s) · ${report.totalPoints} points\n`
      )
      for (const [status, n] of Object.entries(report.counts)) {
        process.stdout.write(`    ${chalk.dim(status.padEnd(12))} ${n}\n`)
      }
      if (report.unestimated.length > 0) {
        process.stdout.write(
          `    ${chalk.yellow(`${report.unestimated.length} unestimated`)} ` +
          `${chalk.dim('— absent from every points total')}\n`
        )
      }
      process.stdout.write('\n')
    }
  )
}

async function runVelocity(opts: CommonOpts): Promise<void> {
  await runStateReport(
    'velocity',
    opts,
    buildVelocityReport,
    renderVelocityMarkdown,
    report => {
      process.stdout.write(`\n  ${chalk.bold('Velocity')}\n\n`)
      if (report.sprints.length === 0) {
        process.stdout.write(`    ${chalk.dim('No completed sprints yet.')}\n\n`)
        return
      }
      for (const s of report.sprints) {
        process.stdout.write(`    sprint ${String(s.number).padStart(2)}  ${String(s.velocity).padStart(4)} pts\n`)
      }
      process.stdout.write(`\n    ${chalk.bold(`avg ${report.average}`)} ${chalk.dim('points/sprint')}\n`)
      if (!report.meaningful) {
        process.stdout.write(
          `    ${chalk.yellow(`only ${report.sprints.length} sprint(s)`)} ` +
          `${chalk.dim(`— velocity becomes meaningful at ${VELOCITY_MIN_SPRINTS}`)}\n`
        )
      }
      process.stdout.write('\n')
    }
  )
}

async function runFlow(opts: CommonOpts): Promise<void> {
  await runStateReport(
    'flow',
    opts,
    buildFlowReport,
    renderFlowMarkdown,
    report => {
      process.stdout.write(`\n  ${chalk.bold('Flow')}\n\n`)
      if (report.completed.length === 0) {
        process.stdout.write(`    ${chalk.dim('No completed stories with dates yet.')}\n`)
      } else {
        process.stdout.write(
          `    cycle time  median ${report.median}d · 85th pct ${report.p85}d ` +
          `${chalk.dim(`(${report.completed.length} stories)`)}\n`
        )
      }
      if (report.inFlight.length > 0) {
        const oldest = report.inFlight[0]
        process.stdout.write(
          `    in flight   ${report.inFlight.length} · oldest ${oldest.id} at ${oldest.ageDays}d\n`
        )
      }
      process.stdout.write('\n')
    }
  )
}

async function runContributors(opts: CommonOpts): Promise<void> {
  const config = await loadConfig()
  const projectRoot = process.cwd()
  const cwd = git.repoRoot(projectRoot) ?? projectRoot

  const sources = sourcesFor(config, projectRoot, opts.app)

  const identity = (config.reports?.contributor_identity ?? 'aggregate') as ContributorIdentity
  const report = buildContributorsReport(cwd, {
    since: normaliseSince(opts.since),
    until: opts.until,
    identity,
    sources,
  })

  const format = (opts.format ?? DEFAULT_FORMAT).toLowerCase()
  const content = format === 'json'
    ? JSON.stringify(report, null, 2) + '\n'
    : renderContributorsMarkdown(report, config.project.name)

  if (opts.stdout) {
    process.stdout.write(content)
    return
  }

  const target = await writeReport(projectRoot, 'contributors', format === 'json' ? 'json' : 'md', content)

  process.stdout.write(`\n  ${chalk.bold('Contributors')} ${chalk.dim(`(${report.identity})`)}\n\n`)
  if (report.totalCommits === 0) {
    process.stdout.write(`    ${chalk.dim('No commits in this window.')}\n\n`)
  } else {
    const width = Math.max(...report.rows.map(r => r.key.length), 12)
    for (const row of report.rows) {
      const assisted = row.commits > 0 ? `${Math.round((row.assistedCommits / row.commits) * 100)}%` : '—'
      process.stdout.write(
        `    ${row.key.padEnd(width)}  ${String(row.commits).padStart(4)} commits  ` +
        `${chalk.dim(`${assisted} AI-assisted`)}\n`
      )
    }
    if (report.identity === 'aggregate') {
      process.stdout.write(
        `\n    ${chalk.dim(`${report.contributorCount} contributor${report.contributorCount === 1 ? '' : 's'}, aggregated. Set`)} ` +
        `${chalk.cyan('reports.contributor_identity')} ${chalk.dim('to break this down.')}\n`
      )
    }
    process.stdout.write('\n')
  }

  logger.success(`Written to ${path.relative(projectRoot, target)}`)
  printWorkflowHint('report-contributors')
}

async function runExec(opts: CommonOpts): Promise<void> {
  const config = await loadConfig()
  const projectRoot = process.cwd()
  const coordinator = new StateCoordinator(projectRoot)
  const state = await coordinator.load()
  const cwd = git.repoRoot(projectRoot) ?? projectRoot
  const since = normaliseSince(opts.since)

  // exec must still render when there is no history to read — it carries scope,
  // sprint and quality too. So an unresolvable source set degrades the AI section
  // rather than failing the command.
  let sources: RepoSource[] = []
  try {
    sources = resolveRepoSources(config, { app: opts.app, cwd: projectRoot, configDir: getConfigDir() })
  } catch {
    sources = []
  }

  const report = buildExecReport(state, cwd, {
    projectName: config.project.name,
    since,
    isRepo: sources.length > 0,
    sources,
  })

  const format = (opts.format ?? DEFAULT_FORMAT).toLowerCase()
  const content = format === 'json'
    ? JSON.stringify(report, null, 2) + '\n'
    : renderExecMarkdown(report, { since })

  if (opts.stdout) {
    process.stdout.write(content)
    return
  }

  const target = await writeReport(projectRoot, 'exec', format === 'json' ? 'json' : 'md', content)

  process.stdout.write(`\n  ${chalk.bold(`${report.projectName} — status`)}\n\n`)
  process.stdout.write(
    `    scope     ${report.scope.done}/${report.scope.stories} stories done · ${report.scope.points} points\n`
  )
  if (report.sprint) {
    process.stdout.write(
      `    sprint    ${report.sprint.id} — ${report.sprint.pointsDone}/${report.sprint.pointsTotal} points\n`
    )
  }
  if (report.velocity.average !== null) {
    process.stdout.write(
      `    velocity  ${report.velocity.average} pts/sprint` +
      `${report.velocity.meaningful ? '' : chalk.dim(' (provisional)')}\n`
    )
  }
  process.stdout.write(`    gates     ${report.gates.passing} pass · ${report.gates.failing} fail\n`)
  if (report.ai.total > 0) {
    process.stdout.write(
      `    ai        ${Math.round(report.ai.assistedShare * 100)}% of attributed commits assisted\n`
    )
  }
  if (report.risks.length > 0) {
    process.stdout.write(`\n    ${chalk.yellow(`${report.risks.length} risk(s):`)}\n`)
    for (const risk of report.risks) process.stdout.write(`      ${chalk.dim('· ' + risk)}\n`)
  }
  process.stdout.write('\n')

  logger.success(`Written to ${path.relative(projectRoot, target)}`)
  printWorkflowHint('report-exec')
}

// ---------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------

/** Every runner shares the same failure handling. */
function wrap<T>(run: (opts: T) => Promise<void>): (opts: T) => Promise<void> {
  return async (opts: T) => {
    try {
      await run(opts)
    } catch (err: unknown) {
      logger.error(err instanceof Error ? err.message : String(err))
      process.exit(1)
    }
  }
}

function addCommonOptions(cmd: Command): Command {
  return cmd
    .option('--since <window>', 'Start of the window — 30d, 6w, 2026-01-01')
    .option('--until <window>', 'End of the window')
    .option('--format <format>', 'md | json | csv', DEFAULT_FORMAT)
    .option('--stdout', 'Print instead of writing to aaid_artifacts/reports/')
    .option('--app <name>', 'Workspace: scope to one service. Omitted at a workspace root means every service')
}

export function registerReportCommand(program: Command): void {
  const report = program
    .command('report')
    .description('Generate project reports (no API key needed) — run bare to pick from a list')
    .action(async () => {
      // Bare invocation. Non-TTY must print the list and exit rather than hang:
      // this command runs in CI, where a prompt would block forever.
      if (process.stdin.isTTY !== true) {
        printMenu()
        logger.error('No report chosen and this is not an interactive terminal.')
        process.exit(1)
      }

      const { choice } = await inquirer.prompt<{ choice: string }>([{
        type: 'list',
        name: 'choice',
        message: 'Which report?',
        choices: REPORTS.map(r => ({
          name: `${r.title.padEnd(14)} ${chalk.dim(r.description)}`,
          value: r.id,
          short: r.title,
        })),
      }])

      const chosen = REPORTS.find(r => r.id === choice)
      if (chosen) {
        process.stdout.write(`\n  ${chalk.dim('Direct command:')} ${chalk.cyan(chosen.command)}\n`)
      }

      const runners: Record<string, () => Promise<void>> = {
        'ai-usage':     () => runAiUsage({}),
        gates:          () => runGates({}),
        exec:           () => runExec({}),
        sprint:         () => runSprint({}),
        backlog:        () => runBacklog({}),
        velocity:       () => runVelocity({}),
        flow:           () => runFlow({}),
        contributors:   () => runContributors({}),
      }
      await runners[choice]?.()
    })

  addCommonOptions(
    report
      .command('ai-usage')
      .description('AI-assistance levels, volume and gate-pass correlation, from commit trailers')
      .option('--group-by <field>', 'level | service | month | story | author (author needs opt-in)', 'level')
  ).action(async (opts: CommonOpts & { groupBy?: string }) => {
    try {
      await runAiUsage(opts)
    } catch (err: unknown) {
      logger.error(err instanceof Error ? err.message : String(err))
      process.exit(1)
    }
  })

  addCommonOptions(
    report
      .command('gates')
      .description('Latest result per gate, plus the bypass audit trail')
  ).action(async (opts: CommonOpts) => {
    try {
      await runGates(opts)
    } catch (err: unknown) {
      logger.error(err instanceof Error ? err.message : String(err))
      process.exit(1)
    }
  })

  addCommonOptions(
    report
      .command('exec')
      .description('One-page status summary — scope, sprint, quality, AI assistance, risks')
  ).action(wrap(runExec))

  addCommonOptions(
    report
      .command('sprint')
      .description('Active sprint: goal, stories by status, points burned, blockers')
      .option('--sprint <id>', 'Report on a specific sprint instead of the active one')
  ).action(wrap(runSprint))

  addCommonOptions(
    report
      .command('backlog')
      .description('Stories grouped by epic, with unestimated work called out')
  ).action(wrap(runBacklog))

  addCommonOptions(
    report
      .command('velocity')
      .description('Delivered points per completed sprint, and the trend')
  ).action(wrap(runVelocity))

  addCommonOptions(
    report
      .command('flow')
      .description('Story cycle time — median, 85th percentile, and what is in flight')
  ).action(wrap(runFlow))

  addCommonOptions(
    report
      .command('contributors')
      .description('Commit activity joined to AI attribution (aggregate unless opted in)')
  ).action(wrap(runContributors))

  report
    .command('list')
    .description('List the available reports and their direct commands')
    .action(() => { printMenu() })
}
