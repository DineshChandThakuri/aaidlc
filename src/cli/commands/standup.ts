import path from 'path'
import fs from 'fs-extra'
import { Command } from 'commander'
import chalk from 'chalk'
import ora from 'ora'
import { loadConfig } from '../../core/config-loader.js'
import { StateCoordinator } from '../../core/state-coordinator.js'
import { createAIClient, keySourceFrom } from '../../core/ai-client.js'
import { logger } from '../../core/logger.js'
import type { Sprint, Story, ProjectStatus } from '../../types/artifact.types.js'
import type { AaidConfig } from '../../types/config.types.js'

// ---------------------------------------------------------------------------
// Sprint state analysis
// ---------------------------------------------------------------------------

interface SprintHealth {
  sprintLabel: string
  pct: number
  daysLeft: number
  atRisk: boolean
  velocityNote: string
}

interface SprintAnalysis {
  sprint: Sprint | null
  sprintStories: Story[]
  recentlyDone: Story[]
  inProgress: Story[]
  inReview: Story[]
  blocked: Story[]
  health: SprintHealth | null
}

function analyzeSprintState(tracking: ProjectStatus): SprintAnalysis {
  const sprint = tracking.currentSprintId
    ? tracking.sprints.find(s => s.id === tracking.currentSprintId) ?? null
    : null

  if (!sprint) {
    return {
      sprint: null, sprintStories: [], recentlyDone: [],
      inProgress: [], inReview: [], blocked: [], health: null,
    }
  }

  const sprintStories = tracking.stories.filter(s =>
    sprint.committedStoryIds.includes(s.id)
  )

  const twoDaysAgo = Date.now() - 2 * 24 * 60 * 60 * 1000
  const recentlyDone = sprintStories.filter(s =>
    s.status === 'done' &&
    s.completedAt != null &&
    new Date(s.completedAt).getTime() > twoDaysAgo
  )

  const inProgress = sprintStories.filter(s => s.status === 'in-progress')
  const inReview   = sprintStories.filter(s => s.status === 'in-review')
  const blocked    = sprintStories.filter(s => s.status === 'blocked')

  const done = sprintStories.filter(s => s.status === 'done').length
  const pct  = sprint.committedStoryIds.length === 0
    ? 0
    : Math.round((done / sprint.committedStoryIds.length) * 100)

  const endDate  = new Date(sprint.endDate)
  const today    = new Date()
  const daysLeft = Math.max(0, Math.ceil((endDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24)))
  const atRisk   = pct < 60 && daysLeft < 5

  const completed = tracking.sprints.filter(s => s.status === 'completed')
  const avgVelocity = completed.length > 0
    ? Math.round(completed.reduce((sum, s) => sum + (s.velocity ?? 0), 0) / completed.length)
    : null

  return {
    sprint,
    sprintStories,
    recentlyDone,
    inProgress,
    inReview,
    blocked,
    health: {
      sprintLabel:   `Sprint ${String(sprint.number).padStart(2, '0')}`,
      pct,
      daysLeft,
      atRisk,
      velocityNote: avgVelocity !== null ? `avg ${avgVelocity} pts/sprint` : 'no velocity history',
    },
  }
}

// ---------------------------------------------------------------------------
// Fast mode — state-based rendering
// ---------------------------------------------------------------------------

function renderStandupReport(
  projectName: string,
  date: string,
  analysis: SprintAnalysis
): string {
  const { sprint, recentlyDone, inProgress, inReview, blocked, health } = analysis
  const sep = chalk.dim('─'.repeat(62))
  const lines: string[] = []

  lines.push('')
  lines.push(chalk.bold.white(`  Daily Standup — ${projectName}`))
  lines.push(chalk.dim(`  ${date}`))
  if (sprint && health) {
    lines.push(chalk.dim(`  ${health.sprintLabel} · ${sprint.goal.slice(0, 50)} · ${health.daysLeft} days left`))
  }
  lines.push(`  ${sep}`)
  lines.push('')

  // Yesterday
  lines.push(chalk.bold.green('  YESTERDAY  (completed)'))
  if (recentlyDone.length === 0) {
    lines.push(chalk.dim('    No stories completed in the last 2 days.'))
  } else {
    for (const s of recentlyDone) {
      lines.push(
        `    ${chalk.dim(s.id.padEnd(12))} ${chalk.green(s.title.slice(0, 52))}` +
        chalk.dim(s.storyPoints != null ? `  [${s.storyPoints} pts]` : '')
      )
    }
  }
  lines.push('')

  // Today
  lines.push(chalk.bold.blue('  TODAY  (in progress / in review)'))
  if (inProgress.length === 0 && inReview.length === 0) {
    lines.push(chalk.dim('    No active stories.  Run `aaid story start <STORY-ID>` to begin one.'))
  } else {
    for (const s of inProgress) {
      lines.push(
        `    ${chalk.dim(s.id.padEnd(12))} ${chalk.blue(s.title.slice(0, 46))}` +
        chalk.dim('  [in-progress]')
      )
    }
    for (const s of inReview) {
      lines.push(
        `    ${chalk.dim(s.id.padEnd(12))} ${chalk.yellow(s.title.slice(0, 46))}` +
        chalk.dim('  [in-review]')
      )
    }
  }
  lines.push('')

  // Blockers
  lines.push(chalk.bold.red('  BLOCKERS'))
  if (blocked.length === 0) {
    lines.push(chalk.dim('    None.'))
  } else {
    for (const s of blocked) {
      lines.push(
        `    ${chalk.dim(s.id.padEnd(12))} ${chalk.red(s.title.slice(0, 40))} — ` +
        chalk.dim(s.blockedReason ?? 'no reason given')
      )
    }
  }
  lines.push('')

  // Sprint health
  if (health) {
    lines.push(`  ${sep}`)
    const healthColour = health.atRisk
      ? chalk.red
      : health.pct >= 80 ? chalk.green : chalk.yellow
    const riskBadge = health.atRisk ? chalk.bgRed.white(' AT RISK ') + '  ' : ''
    lines.push(
      `  ${chalk.bold('Sprint health:')}  ${healthColour(health.pct + '%')} complete` +
      `  ·  ${chalk.dim(String(health.daysLeft) + ' days left')}` +
      `  ·  ${chalk.dim(health.velocityNote)}` +
      (health.atRisk ? `  ${riskBadge}` : '')
    )
  }
  lines.push('')

  return lines.join('\n')
}

// ---------------------------------------------------------------------------
// Full mode — AI orchestrator (sequential context passing)
// ---------------------------------------------------------------------------

interface AgentUpdate {
  role: string
  yesterday: string
  today: string
  blockers: string
}

function buildBaseContext(analysis: SprintAnalysis, projectName: string): string {
  const { sprint, sprintStories, recentlyDone, inProgress, inReview, blocked } = analysis
  const lines = [`Project: ${projectName}`]

  if (sprint) {
    lines.push(`Active sprint: ${sprint.id} — "${sprint.goal}"`)
    lines.push(`Sprint period: ${sprint.startDate} → ${sprint.endDate}`)
  }

  lines.push(`Sprint stories total: ${sprintStories.length}`)
  lines.push(
    `Done (last 48h): ${
      recentlyDone.length > 0
        ? recentlyDone.map(s => `${s.id} "${s.title}"`).join(', ')
        : 'none'
    }`
  )
  lines.push(`In progress: ${inProgress.length > 0 ? inProgress.map(s => s.id).join(', ') : 'none'}`)
  lines.push(`In review:   ${inReview.length > 0 ? inReview.map(s => s.id).join(', ') : 'none'}`)
  lines.push(
    `Blocked: ${
      blocked.length > 0
        ? blocked.map(s => `${s.id} (${s.blockedReason ?? 'no reason'})`).join(', ')
        : 'none'
    }`
  )

  return lines.join('\n')
}

const AGENT_ROLES = [
  {
    role: 'Dev',
    focus: 'implementation progress, code changes, pull requests, technical debt',
    colour: chalk.blue,
  },
  {
    role: 'QA',
    focus: 'test coverage, test case execution, acceptance criteria verification, quality issues',
    colour: chalk.cyan,
  },
  {
    role: 'Security',
    focus: 'security scan results, dependency vulnerabilities, security review findings',
    colour: chalk.magenta,
  },
  {
    role: 'Architect',
    focus: 'architectural decisions, ADRs, design concerns blocking stories, technical guidance',
    colour: chalk.white,
  },
] as const

async function runOrchestratedStandup(
  analysis: SprintAnalysis,
  projectName: string,
  config: AaidConfig
): Promise<AgentUpdate[]> {
  const ai = createAIClient(
    config.agents.ai_provider,
    config.agents.model,
    keySourceFrom(config.agents),
    config.agents.base_url
  )

  let cumulativeContext = buildBaseContext(analysis, projectName)
  const updates: AgentUpdate[] = []

  for (const agentRole of AGENT_ROLES) {
    const spinner = ora(`  ${agentRole.role} reporting…`).start()

    const systemPrompt =
      `You are the ${agentRole.role} team member giving a standup update for project "${projectName}". ` +
      `Your focus area: ${agentRole.focus}. ` +
      `Based on the sprint context provided, give a concise standup in EXACTLY this format:\n` +
      `Yesterday: <one sentence>\n` +
      `Today: <one sentence>\n` +
      `Blockers: <one sentence or "None">\n\n` +
      `Be specific with story IDs. Do not add any text outside these three lines.`

    const userMessage =
      `Sprint context:\n${cumulativeContext}\n\n` +
      `Give your standup update as the ${agentRole.role} team member.`

    try {
      const response = await ai.complete(systemPrompt, userMessage, { maxTokens: 250 })
      spinner.succeed(`  ${agentRole.role}`)

      const yMatch = response.match(/Yesterday:\s*(.+)/i)
      const tMatch = response.match(/Today:\s*(.+)/i)
      const bMatch = response.match(/Blockers:\s*(.+)/i)

      const update: AgentUpdate = {
        role:      agentRole.role,
        yesterday: yMatch?.[1]?.trim() ?? '—',
        today:     tMatch?.[1]?.trim() ?? '—',
        blockers:  bMatch?.[1]?.trim() ?? 'None',
      }

      updates.push(update)
      cumulativeContext +=
        `\n\n${agentRole.role} standup:\n` +
        `Yesterday: ${update.yesterday}\n` +
        `Today: ${update.today}\n` +
        `Blockers: ${update.blockers}`
    } catch {
      spinner.fail(`  ${agentRole.role} (agent unavailable)`)
      updates.push({ role: agentRole.role, yesterday: '—', today: '—', blockers: 'Agent unavailable' })
    }
  }

  return updates
}

function renderOrchestratedReport(
  projectName: string,
  date: string,
  analysis: SprintAnalysis,
  updates: AgentUpdate[]
): string {
  const { sprint, health } = analysis
  const sep = chalk.dim('─'.repeat(62))
  const lines: string[] = []

  lines.push('')
  lines.push(chalk.bold.white(`  Daily Standup — ${projectName}  (AI Orchestrated)`))
  lines.push(chalk.dim(`  ${date}`))
  if (sprint && health) {
    lines.push(chalk.dim(`  ${health.sprintLabel} · ${sprint.goal.slice(0, 50)} · ${health.daysLeft} days left`))
  }
  lines.push(`  ${sep}`)

  for (const u of updates) {
    const roleConf = AGENT_ROLES.find(r => r.role === u.role)
    const colour   = roleConf?.colour ?? chalk.white
    const line     = `── ${u.role.toUpperCase()} ${'─'.repeat(Math.max(0, 52 - u.role.length))}`

    lines.push('')
    lines.push(colour(`  ${line}`))
    lines.push(`  ${chalk.dim('Yesterday:')} ${u.yesterday}`)
    lines.push(`  ${chalk.dim('Today:    ')} ${u.today}`)
    if (u.blockers !== 'None' && u.blockers !== '—' && u.blockers !== 'Agent unavailable') {
      lines.push(`  ${chalk.red('Blockers: ')} ${chalk.red(u.blockers)}`)
    } else if (u.blockers === 'Agent unavailable') {
      lines.push(`  ${chalk.dim('Blockers: ')} ${chalk.dim('(agent unavailable)')}`)
    } else {
      lines.push(`  ${chalk.dim('Blockers: ')} ${chalk.dim('None')}`)
    }
  }

  lines.push('')
  lines.push(`  ${sep}`)
  if (health) {
    const healthColour = health.atRisk ? chalk.red : health.pct >= 80 ? chalk.green : chalk.yellow
    const riskBadge = health.atRisk ? `  ${chalk.bgRed.white(' AT RISK ')}` : ''
    lines.push(
      `  ${chalk.bold('Sprint health:')}  ${healthColour(health.pct + '%')} complete` +
      `  ·  ${chalk.dim(String(health.daysLeft) + ' days left')}` +
      `  ·  ${chalk.dim(health.velocityNote)}${riskBadge}`
    )
  }
  lines.push('')

  return lines.join('\n')
}

// ---------------------------------------------------------------------------
// Save report to aaid_artifacts/standups/
// ---------------------------------------------------------------------------

async function saveReport(projectRoot: string, date: string, content: string): Promise<string> {
  const standupDir = path.join(projectRoot, 'aaid_artifacts', 'standups')
  await fs.ensureDir(standupDir)
  const filePath = path.join(standupDir, `${date}.md`)
  // Strip ANSI colour codes for the saved markdown
  const plain = content.replace(/\x1B\[[0-9;]*m/g, '')
  await fs.writeFile(filePath, plain, 'utf8')
  return filePath
}

// ---------------------------------------------------------------------------
// Register
// ---------------------------------------------------------------------------

export function registerStandupCommand(program: Command): void {
  program
    .command('standup')
    .description('Daily standup report — sprint state summary (add --full for AI agent orchestration)')
    .option('--full', 'Invoke AI agents sequentially, each aware of previous agents\' updates')
    .option('--save', 'Save the report to aaid_artifacts/standups/YYYY-MM-DD.md')
    .action(async (opts: { full?: boolean; save?: boolean }) => {
      const spinner = ora('Loading sprint state…').start()

      try {
        const config      = await loadConfig()
        const projectRoot = process.cwd()
        const coordinator = new StateCoordinator(projectRoot)
        const state       = await coordinator.load()
        const tracking    = state.tracking
        spinner.succeed('State loaded')

        const analysis = analyzeSprintState(tracking)
        const date     = new Date().toISOString().slice(0, 10)

        if (!analysis.sprint) {
          logger.warn('No active sprint.  Run `aaid sprint plan` to create one first.')
          process.exit(0)
        }

        let report: string

        if (opts.full) {
          process.stdout.write(chalk.dim('\n  Running AI standup orchestrator…\n'))
          const updates = await runOrchestratedStandup(analysis, config.project.name, config)
          report = renderOrchestratedReport(config.project.name, date, analysis, updates)
        } else {
          report = renderStandupReport(config.project.name, date, analysis)
        }

        process.stdout.write(report)

        if (opts.save) {
          const savedPath = await saveReport(projectRoot, date, report)
          logger.success(`Report saved → ${path.relative(projectRoot, savedPath)}`)
        }
      } catch (err: unknown) {
        spinner.fail('Standup failed')
        logger.error(err instanceof Error ? err.message : String(err))
        process.exit(1)
      }
    })
}
