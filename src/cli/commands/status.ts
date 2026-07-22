import path from 'path'
import fs from 'fs-extra'
import { Command } from 'commander'
import chalk from 'chalk'
import { loadConfig } from '../../core/config-loader.js'
import { StateCoordinator } from '../../core/state-coordinator.js'
import { logger } from '../../core/logger.js'
import { isWorkspace, stackLabel } from '../../types/config.types.js'
import type { AaidConfig } from '../../types/config.types.js'
import type { ProjectStatus, Sprint, Story } from '../../types/artifact.types.js'
import type { SdlcState, GateBypass } from '../../types/agent.types.js'
import type { AaidState } from '../../core/state-coordinator.js'

// ---------------------------------------------------------------------------
// Artifact existence check
// ---------------------------------------------------------------------------

interface ArtifactCheck {
  key: string
  label: string
  exists: boolean
}

async function checkPlanningArtifacts(projectRoot: string): Promise<ArtifactCheck[]> {
  const planningDir = path.join(projectRoot, 'aaid_artifacts', 'planning')

  const artifacts: Array<{ key: string; label: string; filename: string }> = [
    { key: 'project-plan', label: 'project-plan.md', filename: 'project-plan.md' },
    { key: 'brd',          label: 'brd.md',          filename: 'brd.md' },
    { key: 'prd',          label: 'prd.md',           filename: 'prd.md' },
    { key: 'srs',          label: 'srs.md',           filename: 'srs.md' },
    { key: 'design',       label: 'design.md',        filename: 'design.md' },
    { key: 'architecture', label: 'architecture.md',  filename: 'architecture.md' },
    { key: 'backlog',      label: 'backlog.md',        filename: 'backlog.md' },
    { key: 'gtm',          label: 'gtm.md',           filename: 'gtm.md' },
  ]

  const results: ArtifactCheck[] = []
  for (const a of artifacts) {
    // New layout: planning/<base>/<base>.md  (fall back to legacy flat path)
    const base       = a.filename.replace(/\.md$/, '')
    const folderPath = path.join(planningDir, base, a.filename)
    const legacyPath = path.join(planningDir, a.filename)
    const exists = (await fs.pathExists(folderPath)) || (await fs.pathExists(legacyPath))
    results.push({ key: a.key, label: a.label, exists })
  }
  return results
}

// ---------------------------------------------------------------------------
// Gate results
// ---------------------------------------------------------------------------

interface GateStatus {
  name: string
  passed: boolean | null   // null = never run
  detail?: string
}

function buildGateStatuses(sdlc: SdlcState): GateStatus[] {
  const gates: Array<{ key: string; label: string }> = [
    { key: 'design-review',  label: 'design-review' },
    { key: 'ux-review',      label: 'ux-review' },
    { key: 'code-standards', label: 'code-standards' },
    { key: 'test-coverage',  label: 'test-coverage' },
  ]

  return gates.map(g => {
    const result = sdlc.gates.results[g.key]
    if (!result) return { name: g.label, passed: null }

    let detail: string | undefined
    if (!result.passed && result.reason) detail = result.reason
    return { name: g.label, passed: result.passed, detail }
  })
}

// ---------------------------------------------------------------------------
// Current sprint
// ---------------------------------------------------------------------------

interface SprintSummary {
  sprint: Sprint | null
  stories: Story[]
  pct: number
}

function buildSprintSummary(tracking: ProjectStatus): SprintSummary {
  if (!tracking.currentSprintId) {
    return { sprint: null, stories: [], pct: 0 }
  }

  const sprint = tracking.sprints.find(s => s.id === tracking.currentSprintId) ?? null
  if (!sprint) return { sprint: null, stories: [], pct: 0 }

  const stories = tracking.stories.filter(s =>
    sprint.committedStoryIds.includes(s.id)
  )

  const done = stories.filter(s => s.status === 'done').length
  const pct = sprint.committedStoryIds.length === 0
    ? 0
    : Math.round((done / sprint.committedStoryIds.length) * 100)

  return { sprint, stories, pct }
}

// ---------------------------------------------------------------------------
// Rendering helpers
// ---------------------------------------------------------------------------

const tick = chalk.green('✓')
const cross = chalk.red('✗')

function renderArtifactRow(checks: ArtifactCheck[]): string {
  return '  ' + checks.map(c => {
    if (c.exists) return tick + ' ' + chalk.dim(c.label)
    return cross + ' ' + chalk.dim(c.label) + chalk.red(' (not generated)')
  }).join('   ')
}

function renderSprintBoard(summary: SprintSummary): string {
  if (!summary.sprint) return chalk.dim('  No active sprint.')

  const counts: Record<string, number> = {
    done: 0, 'in-progress': 0, 'in-review': 0, blocked: 0, backlog: 0,
  }
  for (const s of summary.stories) {
    const k = s.status
    counts[k] = (counts[k] ?? 0) + 1
  }

  const sprintLabel = `Sprint ${String(summary.sprint.number).padStart(2, '0')}`

  return (
    `  ${chalk.bold.white(sprintLabel)} (${summary.pct}% complete)\n` +
    `    done: ${chalk.green(counts['done'] ?? 0)}` +
    `   in-progress: ${chalk.blue(counts['in-progress'] ?? 0)}` +
    `   in-review: ${chalk.yellow(counts['in-review'] ?? 0)}` +
    `   blocked: ${chalk.red(counts['blocked'] ?? 0)}` +
    `   backlog: ${chalk.dim(counts['backlog'] ?? 0)}`
  )
}

function renderGateRow(gates: GateStatus[]): string {
  return '  ' + gates.map(g => {
    if (g.passed === null) return chalk.dim(`- ${g.name} (never run)`)
    if (g.passed) return tick + ' ' + chalk.dim(g.name)
    const detail = g.detail ? chalk.red(` (${g.detail})`) : ''
    return cross + ' ' + chalk.dim(g.name) + detail
  }).join('   ')
}

function renderActiveBypasses(bypasses: GateBypass[]): string {
  const now = new Date()
  const active = bypasses.filter(b => !b.expiresAt || new Date(b.expiresAt) > now)
  if (active.length === 0) return ''
  return active.map(b => {
    const expiry = b.expiresAt ? ` (expires ${b.expiresAt})` : ' (no expiry)'
    return `  ${chalk.yellow('⚠')} ${chalk.yellow(`BYPASSED: ${b.gate}`)}${chalk.dim(expiry)} — ${chalk.dim(b.reason)}`
  }).join('\n')
}

// ---------------------------------------------------------------------------
// Print
// ---------------------------------------------------------------------------

function printStatus(
  config: AaidConfig,
  state: AaidState,
  artifacts: ArtifactCheck[]
): void {
  const tracking = state.tracking
  const sdlc = state.sdlc
  const phase = sdlc.phase ?? chalk.dim('not started')
  const sprintSummary = buildSprintSummary(tracking)
  const gates = buildGateStatuses(sdlc)
  const bypassBlock = renderActiveBypasses(state.gate_bypasses ?? [])

  const sep = chalk.dim('─'.repeat(62))

  process.stdout.write('\n')
  process.stdout.write(chalk.bold(`  Project: ${config.project.name}`) + '\n')
  if (isWorkspace(config)) {
    process.stdout.write(chalk.dim(`  Mode:    workspace (${config.apps!.length} service${config.apps!.length !== 1 ? 's' : ''})`) + '\n')
    for (const app of config.apps!) {
      const fw = app.framework !== 'none' ? ` / ${app.framework}` : ''
      process.stdout.write(chalk.dim(`           • ${app.name}  ${app.language}${fw}  →  ${app.path}`) + '\n')
    }
  } else {
    process.stdout.write(chalk.dim(`  Stack:   ${stackLabel(config)}`) + '\n')
  }
  process.stdout.write(`  Phase:   ${chalk.cyan(String(phase))}` + '\n')
  process.stdout.write('\n')

  // Planning artifacts
  process.stdout.write(chalk.bold.white('  PLANNING ARTIFACTS') + '\n')
  process.stdout.write(sep + '\n')
  process.stdout.write(renderArtifactRow(artifacts.slice(0, 4)) + '\n')
  process.stdout.write(renderArtifactRow(artifacts.slice(4)) + '\n')
  process.stdout.write('\n')

  // Sprint
  process.stdout.write(chalk.bold.white('  CURRENT SPRINT') + '\n')
  process.stdout.write(sep + '\n')
  process.stdout.write(renderSprintBoard(sprintSummary) + '\n')
  process.stdout.write('\n')

  // Quality gates
  process.stdout.write(chalk.bold.white('  QUALITY GATES (last run)') + '\n')
  process.stdout.write(sep + '\n')
  process.stdout.write(renderGateRow(gates) + '\n')
  if (bypassBlock) {
    process.stdout.write(bypassBlock + '\n')
  }
  process.stdout.write('\n')

  // Footer
  const deferred = tracking.deferred.length
  const overall = tracking.progress.overall

  const deferredLabel = deferred > 0
    ? chalk.yellow(`DEFERRED: ${deferred} item(s)`)
    : chalk.dim('DEFERRED: 0')

  const overallLabel = overall >= 80
    ? chalk.green(`OVERALL PROGRESS: ${overall}%`)
    : overall >= 40
    ? chalk.yellow(`OVERALL PROGRESS: ${overall}%`)
    : chalk.red(`OVERALL PROGRESS: ${overall}%`)

  process.stdout.write(`  ${deferredLabel}   |   ${overallLabel}\n\n`)
}

// ---------------------------------------------------------------------------
// Register
// ---------------------------------------------------------------------------

export function registerStatusCommand(program: Command): void {
  program
    .command('status')
    .description('Print a unified project status view')
    .action(async () => {
      try {
        const config = await loadConfig()
        const projectRoot = process.cwd()
        const coordinator = new StateCoordinator(projectRoot)
        const state = await coordinator.load()
        const artifacts = await checkPlanningArtifacts(projectRoot)

        printStatus(config, state, artifacts)
      } catch (err: unknown) {
        logger.error(err instanceof Error ? err.message : String(err))
        process.exit(1)
      }
    })
}
