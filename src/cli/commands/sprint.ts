import { Command } from 'commander'
import chalk from 'chalk'
import ora from 'ora'
import inquirer from 'inquirer'
import { loadConfig } from '../../core/config-loader.js'
import { StateCoordinator } from '../../core/state-coordinator.js'
import { TrackingManager } from '../../core/tracking-manager.js'
import { writeLiveContext } from '../../core/context-writer.js'
import { logger } from '../../core/logger.js'
import { printWorkflowHint } from '../../core/next-steps.js'
import { checkReviewGate } from '../../core/review-gate.js'
import type { Sprint, Story, ItemStatus, ProjectStatus } from '../../types/artifact.types.js'

const FIBONACCI = [1, 2, 3, 5, 8, 13, 21]

// ---------------------------------------------------------------------------
// Board rendering
// ---------------------------------------------------------------------------

const COLUMNS: Array<{ status: ItemStatus; label: string; colour: (s: string) => string }> = [
  { status: 'backlog',     label: 'BACKLOG',      colour: chalk.dim },
  { status: 'in-progress', label: 'IN-PROGRESS',  colour: chalk.blue },
  { status: 'in-review',   label: 'IN-REVIEW',    colour: chalk.yellow },
  { status: 'done',        label: 'DONE',          colour: chalk.green },
  { status: 'blocked',     label: 'BLOCKED',       colour: chalk.red },
]

function renderBoard(sprint: Sprint, stories: Story[]): void {
  const colWidth = 22
  const sep = chalk.dim('─'.repeat(colWidth * COLUMNS.length + COLUMNS.length - 1))

  const sprintLabel = `Sprint ${String(sprint.number).padStart(2, '0')} — ${sprint.goal}`
  process.stdout.write(`\n  ${chalk.bold.white(sprintLabel)}\n`)
  process.stdout.write(`  ${chalk.dim(`${sprint.startDate} → ${sprint.endDate}`)}\n\n`)

  // Header row
  process.stdout.write(
    COLUMNS.map(c => c.colour(c.label.padEnd(colWidth))).join(' ') + '\n'
  )
  process.stdout.write(sep + '\n')

  // Group stories
  const byStatus: Record<string, Story[]> = {}
  for (const col of COLUMNS) byStatus[col.status] = []
  for (const story of stories) {
    const k = story.status
    if (byStatus[k]) byStatus[k].push(story)
  }

  // Row count
  const maxRows = Math.max(...COLUMNS.map(c => byStatus[c.status].length))

  for (let i = 0; i < maxRows; i++) {
    const row = COLUMNS.map(col => {
      const story = byStatus[col.status][i]
      if (!story) return ''.padEnd(colWidth)
      const label = `${story.id}: ${story.title}`.slice(0, colWidth - 1).padEnd(colWidth)
      return col.colour(label)
    }).join(' ')
    process.stdout.write(row + '\n')
  }

  process.stdout.write('\n')
}

// ---------------------------------------------------------------------------
// Progress display
// ---------------------------------------------------------------------------

function renderProgress(tracking: import('../../types/artifact.types.js').ProjectStatus): void {
  const { progress, epics, sprints, currentSprintId } = tracking

  process.stdout.write('\n')
  process.stdout.write(chalk.bold.white('  PROGRESS OVERVIEW') + '\n')
  process.stdout.write(chalk.dim('  ' + '─'.repeat(50)) + '\n')

  // Overall
  const overallBar = progressBar(progress.overall)
  process.stdout.write(`  ${chalk.bold('Overall:')}  ${overallBar} ${chalk.bold(String(progress.overall) + '%')}\n`)

  // Current sprint
  if (currentSprintId) {
    const sprint = sprints.find(s => s.id === currentSprintId)
    const sprintLabel = sprint
      ? `Sprint ${String(sprint.number).padStart(2, '0')}`
      : currentSprintId
    const sprintBar = progressBar(progress.currentSprint)
    process.stdout.write(`  ${chalk.bold('Sprint:  ')}  ${sprintBar} ${chalk.bold(String(progress.currentSprint) + '%')}  ${chalk.dim(sprintLabel)}\n`)
  }

  // Per epic
  if (epics.length > 0) {
    process.stdout.write('\n')
    process.stdout.write(chalk.dim('  Per epic:\n'))
    for (const epic of epics) {
      const pct = progress.byEpic[epic.id] ?? 0
      const bar = progressBar(pct)
      process.stdout.write(`    ${bar} ${String(pct).padStart(3)}%  ${chalk.dim(epic.id + ':')} ${epic.title.slice(0, 35)}\n`)
    }
  }

  process.stdout.write('\n')
}

function progressBar(pct: number, width = 20): string {
  const filled = Math.round((pct / 100) * width)
  const empty  = width - filled
  const colour = pct >= 80 ? chalk.green : pct >= 40 ? chalk.yellow : chalk.red
  return colour('█'.repeat(filled)) + chalk.dim('░'.repeat(empty))
}

function renderVelocity(tracking: ProjectStatus): void {
  const completed = tracking.sprints.filter(s => s.status === 'completed')

  process.stdout.write('\n')
  process.stdout.write(chalk.bold.white('  VELOCITY HISTORY') + '\n')
  process.stdout.write(chalk.dim('  ' + '─'.repeat(60)) + '\n')

  if (completed.length === 0) {
    process.stdout.write(chalk.dim('  No completed sprints yet.\n\n'))
    return
  }

  const maxVel = Math.max(...completed.map(s => s.velocity ?? 0), 1)

  for (const sprint of completed) {
    const vel   = sprint.velocity ?? 0
    const bar   = progressBar(Math.round((vel / maxVel) * 100), 16)
    const label = `Sprint ${String(sprint.number).padStart(2, '0')}`
    const date  = sprint.completedAt ? sprint.completedAt.slice(0, 10) : sprint.endDate
    process.stdout.write(
      `  ${chalk.dim(label)}  ${bar}  ${chalk.bold(String(vel).padStart(3))} pts` +
      `  ${chalk.dim(date)}\n`
    )
  }

  const total = completed.reduce((s, sp) => s + (sp.velocity ?? 0), 0)
  const avg   = Math.round(total / completed.length)
  process.stdout.write('\n')
  process.stdout.write(chalk.dim(`  Average velocity: ${avg} pts/sprint  |  ${completed.length} sprint(s) completed\n\n`))
}

// ---------------------------------------------------------------------------
// Sprint planner (lightweight — proposes a sprint and confirms creation)
// ---------------------------------------------------------------------------

async function proposeSprint(tracking: import('../../types/artifact.types.js').ProjectStatus): Promise<Sprint | null> {
  const backlogStories = tracking.stories.filter(s => s.status === 'backlog')

  if (backlogStories.length === 0) {
    logger.warn('No backlog stories available to plan a sprint.')
    return null
  }

  const nextNumber = tracking.sprints.length + 1
  const today = new Date()
  const twoWeeks = new Date(today.getTime() + 14 * 24 * 60 * 60 * 1000)
  const startDate = today.toISOString().slice(0, 10)
  const endDate = twoWeeks.toISOString().slice(0, 10)

  // Show proposed stories (up to 8)
  const proposed = backlogStories.slice(0, 8)

  process.stdout.write('\n')
  process.stdout.write(chalk.bold(`  Proposed Sprint ${String(nextNumber).padStart(2, '0')}\n`))
  process.stdout.write(chalk.dim(`  ${startDate} → ${endDate}\n\n`))

  for (const s of proposed) {
    process.stdout.write(
      `  ${chalk.dim(s.id.padEnd(12))} ${s.title.slice(0, 50)}  ` +
      chalk.dim(`[${s.storyPoints ?? '?'} pts]`) + '\n'
    )
  }

  process.stdout.write('\n')

  const { goal, confirmed } = await inquirer.prompt<{ goal: string; confirmed: boolean }>([
    {
      type: 'input',
      name: 'goal',
      message: `Sprint ${nextNumber} goal:`,
      default: `Complete sprint ${nextNumber} stories`,
    },
    {
      type: 'confirm',
      name: 'confirmed',
      message: `Create Sprint ${String(nextNumber).padStart(2, '0')} with ${proposed.length} stories?`,
      default: true,
    },
  ])

  if (!confirmed) return null

  const sprint: Sprint = {
    id:                 `SPRINT-${String(nextNumber).padStart(2, '0')}`,
    number:             nextNumber,
    goal,
    startDate,
    endDate,
    committedStoryIds:  proposed.map(s => s.id),
    status:             'planned',
    createdAt:          new Date().toISOString(),
  }

  return sprint
}

// ---------------------------------------------------------------------------
// Complete sprint
// ---------------------------------------------------------------------------

async function completeSprint(
  sprint: Sprint,
  stories: Story[],
  trackingManager: TrackingManager
): Promise<void> {
  const incomplete = stories.filter(s =>
    s.status !== 'done' && sprint.committedStoryIds.includes(s.id)
  )

  if (incomplete.length > 0) {
    process.stdout.write(
      chalk.yellow(`\n  ${incomplete.length} incomplete story/stories:\n`)
    )
    for (const s of incomplete) {
      process.stdout.write(`    ${chalk.dim(s.id)} ${s.title}\n`)
    }
    process.stdout.write('\n')

    const { action } = await inquirer.prompt<{ action: 'defer' | 'carry-over' | 'skip' }>([
      {
        type: 'list',
        name: 'action',
        message: 'How should incomplete stories be handled?',
        choices: [
          { name: 'Defer them (mark deferred)', value: 'defer' },
          { name: 'Carry over to next sprint (stay in backlog)', value: 'carry-over' },
          { name: 'Skip (leave as-is)', value: 'skip' },
        ],
      },
    ])

    if (action === 'defer') {
      for (const s of incomplete) {
        await trackingManager.updateStoryStatus(s.id, 'deferred', {
          deferredReason: `Sprint ${sprint.id} completed without finishing this story`,
        })
        logger.info(`Deferred: ${s.id}`)
      }
    } else if (action === 'carry-over') {
      for (const s of incomplete) {
        await trackingManager.updateStoryStatus(s.id, 'backlog')
        logger.info(`Carried over to backlog: ${s.id}`)
      }
    }
  }

  // Calculate velocity — sum of story points for done stories in this sprint
  const velocity = stories
    .filter(s => s.status === 'done' && sprint.committedStoryIds.includes(s.id))
    .reduce((sum, s) => sum + (s.storyPoints ?? 0), 0)

  await trackingManager.completeSprint(sprint.id, velocity)
  logger.success(`Sprint ${sprint.id} completed.  Velocity: ${velocity} pts`)
}

// ---------------------------------------------------------------------------
// Register
// ---------------------------------------------------------------------------

export function registerSprintCommand(program: Command): void {

  // -----------------------------------------------------------------------
  // sprint sub-commands
  // -----------------------------------------------------------------------
  program
    .command('sprint <subcommand>')
    .description('Sprint management: plan | status | progress | complete | defer')
    .argument('[storyId]',  'Story ID (used with defer)')
    .argument('[reason]',   'Reason (used with defer)')
    .action(async (subcommand: string, storyId?: string, reason?: string) => {
      const spinner = ora('Loading config…').start()

      try {
        const config = await loadConfig()
        spinner.succeed('Config loaded')

        const projectRoot = process.cwd()
        const coordinator = new StateCoordinator(projectRoot)
        const trackingManager = new TrackingManager(coordinator)
        const state = await coordinator.load()
        const tracking = state.tracking

        switch (subcommand) {
          // ----------------------------------------------------------------
          case 'plan': {
            // Blocking-review gate — halts planning if an artifact review fails (opt-in)
            const reviewGate = await checkReviewGate(projectRoot, config, coordinator)
            if (reviewGate.blocked) {
              spinner.stop()
              logger.error('Sprint planning blocked by adversarial review:')
              for (const m of reviewGate.messages) process.stdout.write(`    ${chalk.red('✕')} ${m}\n`)
              logger.info('Fix the artifact(s) and re-run `aaid review <artifact>` (or `/aaid-review` in chat),')
              logger.info('or override with `aaid gate skip adversarial-review -r "reason"`.')
              process.exit(1)
            }
            const proposedSprint = await proposeSprint(tracking)
            if (!proposedSprint) {
              logger.warn('Sprint planning aborted.')
              break
            }
            await trackingManager.createSprint(proposedSprint)
            await trackingManager.activateSprint(proposedSprint.id)
            logger.success(`Sprint ${proposedSprint.id} created and activated.`)
            void writeLiveContext(projectRoot, config, coordinator)
            printWorkflowHint('sprint-plan')
            break
          }

          // ----------------------------------------------------------------
          case 'status': {
            const currentId = tracking.currentSprintId
            if (!currentId) {
              logger.warn('No active sprint. Run `aaid sprint plan` to create one.')
              break
            }
            const activeSprint = tracking.sprints.find(s => s.id === currentId)
            if (!activeSprint) {
              logger.error(`Sprint ${currentId} not found in state.`)
              break
            }
            const sprintStories = tracking.stories.filter(
              s => activeSprint.committedStoryIds.includes(s.id)
            )
            spinner.stop()
            renderBoard(activeSprint, sprintStories)
            break
          }

          // ----------------------------------------------------------------
          case 'progress': {
            spinner.stop()
            renderProgress(tracking)
            break
          }

          // ----------------------------------------------------------------
          case 'complete': {
            const currentId = tracking.currentSprintId
            if (!currentId) {
              logger.warn('No active sprint to complete.')
              break
            }
            const activeSprint = tracking.sprints.find(s => s.id === currentId)
            if (!activeSprint) {
              logger.error(`Sprint ${currentId} not found.`)
              break
            }
            const sprintStories = tracking.stories.filter(
              s => activeSprint.committedStoryIds.includes(s.id)
            )
            spinner.stop()
            await completeSprint(activeSprint, sprintStories, trackingManager)
            void writeLiveContext(projectRoot, config, coordinator)
            printWorkflowHint('sprint-complete')
            break
          }

          // ----------------------------------------------------------------
          case 'defer': {
            const targetId = storyId
            const deferReason = reason ?? 'Manually deferred from sprint'

            if (!targetId) {
              logger.error('Usage: aaid sprint defer <STORY-ID> "reason"')
              process.exit(1)
            }

            await trackingManager.updateStoryStatus(targetId, 'deferred', {
              deferredReason: deferReason,
            })
            logger.success(`Story ${targetId} deferred: ${deferReason}`)
            void writeLiveContext(projectRoot, config, coordinator)
            break
          }

          // ----------------------------------------------------------------
          case 'velocity': {
            spinner.stop()
            renderVelocity(tracking)
            break
          }

          // ----------------------------------------------------------------
          default:
            logger.error(
              `Unknown sprint subcommand: "${subcommand}". ` +
              'Valid: plan | status | progress | complete | defer | velocity'
            )
            process.exit(1)
        }
      } catch (err: unknown) {
        spinner.fail('Sprint command failed')
        logger.error(err instanceof Error ? err.message : String(err))
        process.exit(1)
      }
    })

  // -----------------------------------------------------------------------
  // story sub-commands: start / done / block
  // -----------------------------------------------------------------------
  program
    .command('story <subcommand> [storyId] [reason]')
    .description('Story lifecycle: start | review | done | block | add')
    .action(async (subcommand: string, storyId?: string, reason?: string) => {
      const spinner = ora('Loading config…').start()

      try {
        const config = await loadConfig()
        spinner.succeed('Config loaded')

        const projectRoot = process.cwd()
        const coordinator = new StateCoordinator(projectRoot)
        const trackingManager = new TrackingManager(coordinator)

        // ── add: create a new story without a full sprint-plan cycle ─────────
        if (subcommand === 'add') {
          spinner.stop()
          const state    = await coordinator.load()
          const tracking = state.tracking
          const nextId   = `STORY-${String(tracking.stories.length + 1).padStart(3, '0')}`
          const epicChoices = [
            { name: '(none)', value: '' },
            ...tracking.epics.map(e => ({ name: `${e.id}: ${e.title}`, value: e.id })),
          ]

          const answers = await inquirer.prompt<{
            title: string
            epicId: string
            asA: string
            iWant: string
            soThat: string
            storyPoints: number
          }>([
            {
              type: 'input',
              name: 'title',
              message: `Story title (${nextId}):`,
              validate: (v: string) => v.trim().length > 0 || 'Title is required',
            },
            {
              type: 'list',
              name: 'epicId',
              message: 'Assign to epic:',
              choices: epicChoices,
            },
            {
              type: 'input',
              name: 'asA',
              message: 'As a:',
              default: 'user',
            },
            {
              type: 'input',
              name: 'iWant',
              message: 'I want to:',
              validate: (v: string) => v.trim().length > 0 || 'Required',
            },
            {
              type: 'input',
              name: 'soThat',
              message: 'So that:',
              default: '—',
            },
            {
              type: 'list',
              name: 'storyPoints',
              message: 'Story points:',
              choices: FIBONACCI.map(n => ({ name: String(n), value: n })),
              default: 3,
            },
          ])

          const now = new Date().toISOString()
          const story: import('../../types/artifact.types.js').Story = {
            id:                 nextId,
            epicId:             answers.epicId,
            title:              answers.title.trim(),
            asA:                answers.asA,
            iWant:              answers.iWant,
            soThat:             answers.soThat,
            acceptanceCriteria: [],
            status:             'backlog',
            storyPoints:        answers.storyPoints,
            createdAt:          now,
            updatedAt:          now,
          }

          await trackingManager.addStory(story)
          logger.success(`Story ${nextId} added to backlog: ${story.title}`)
          void writeLiveContext(projectRoot, config, coordinator)
          return
        }

        // ── all other subcommands require a storyId ─────────────────────────
        if (!storyId) {
          logger.error(`Usage: aaid story ${subcommand} <STORY-ID> [reason]`)
          process.exit(1)
        }

        switch (subcommand) {
          case 'start': {
            const story = await trackingManager.getStory(storyId)
            if (!story) { logger.error(`Story not found: ${storyId}`); process.exit(1) }
            if (story.status === 'in-progress') {
              logger.warn(`Story ${storyId} is already in-progress.`)
              break
            }
            await trackingManager.updateStoryStatus(storyId, 'in-progress')
            logger.success(`Story ${storyId} started (in-progress).`)
            void writeLiveContext(projectRoot, config, coordinator)
            printWorkflowHint('story-start', { storyId })
            break
          }

          case 'review': {
            const story = await trackingManager.getStory(storyId)
            if (!story) { logger.error(`Story not found: ${storyId}`); process.exit(1) }
            if (story.status === 'in-review') {
              logger.warn(`Story ${storyId} is already in-review.`)
              break
            }
            await trackingManager.updateStoryStatus(storyId, 'in-review')
            logger.success(`Story ${storyId} moved to in-review.`)
            void writeLiveContext(projectRoot, config, coordinator)
            break
          }

          case 'done': {
            const story = await trackingManager.getStory(storyId)
            if (!story) { logger.error(`Story not found: ${storyId}`); process.exit(1) }
            await trackingManager.updateStoryStatus(storyId, 'done')
            logger.success(`Story ${storyId} marked done.`)
            void writeLiveContext(projectRoot, config, coordinator)
            {
              const fresh = (await coordinator.load()).tracking
              const sprintId = fresh.currentSprintId
              const activeSprint = sprintId ? fresh.sprints.find(s => s.id === sprintId) : undefined
              const remaining = activeSprint
                ? fresh.stories.filter(s =>
                    activeSprint.committedStoryIds.includes(s.id) && s.status !== 'done'
                  )
                : []
              if (remaining.length === 0) {
                printWorkflowHint('story-done-sprint-complete')
              } else {
                const nextStoryId = remaining.find(s => s.status === 'backlog')?.id
                printWorkflowHint('story-done-more', nextStoryId ? { nextStoryId } : {})
              }
            }
            break
          }

          case 'block': {
            const blockReason = reason ?? 'Manually blocked'
            const story = await trackingManager.getStory(storyId)
            if (!story) { logger.error(`Story not found: ${storyId}`); process.exit(1) }
            await trackingManager.updateStoryStatus(storyId, 'blocked', {
              blockedReason: blockReason,
            })
            logger.warn(`Story ${storyId} blocked: ${blockReason}`)
            void writeLiveContext(projectRoot, config, coordinator)
            printWorkflowHint('story-blocked', { storyId })
            break
          }

          default:
            logger.error(
              `Unknown story subcommand: "${subcommand}". Valid: add | start | review | done | block`
            )
            process.exit(1)
        }
      } catch (err: unknown) {
        spinner.fail('Story command failed')
        logger.error(err instanceof Error ? err.message : String(err))
        process.exit(1)
      }
    })
}
