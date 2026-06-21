import { Command } from 'commander'
import chalk from 'chalk'
import ora from 'ora'
import inquirer from 'inquirer'
import { loadConfig } from '../../core/config-loader.js'
import { StateCoordinator } from '../../core/state-coordinator.js'
import { TrackingManager } from '../../core/tracking-manager.js'
import { writeLiveContext } from '../../core/context-writer.js'
import { logger } from '../../core/logger.js'
import type { ItemStatus } from '../../types/artifact.types.js'

const VALID_STATUSES: ItemStatus[] = ['backlog', 'in-progress', 'in-review', 'done', 'blocked', 'deferred']

const statusColour = (s: ItemStatus): string => {
  switch (s) {
    case 'done':        return chalk.green(s)
    case 'in-progress': return chalk.blue(s)
    case 'in-review':   return chalk.yellow(s)
    case 'blocked':     return chalk.red(s)
    case 'deferred':    return chalk.dim(s)
    default:            return chalk.dim(s)
  }
}

export function registerEpicCommand(program: Command): void {
  program
    .command('epic <subcommand> [epicId] [value]')
    .description('Epic management: list | add | update')
    .action(async (subcommand: string, epicId?: string, value?: string) => {
      const spinner = ora('Loading config…').start()

      try {
        const config       = await loadConfig()
        spinner.succeed('Config loaded')

        const projectRoot  = process.cwd()
        const coordinator  = new StateCoordinator(projectRoot)
        const trackingManager = new TrackingManager(coordinator)
        const tracking     = await trackingManager.load()

        switch (subcommand) {
          // ------------------------------------------------------------------
          case 'list': {
            spinner.stop()
            const { epics, stories, progress } = tracking

            if (epics.length === 0) {
              process.stdout.write(chalk.dim('\n  No epics yet. Run `aaid sprint plan` or `aaid epic add` to create one.\n\n'))
              break
            }

            const sep = chalk.dim('─'.repeat(66))
            process.stdout.write('\n')
            process.stdout.write(chalk.bold.white('  EPICS\n'))
            process.stdout.write(sep + '\n')

            for (const epic of epics) {
              const pct         = progress.byEpic[epic.id] ?? 0
              const epicStories = stories.filter(s => s.epicId === epic.id)
              const done        = epicStories.filter(s => s.status === 'done').length
              const bar         = progressBar(pct, 14)

              process.stdout.write(
                `\n  ${chalk.bold(epic.id.padEnd(10))} ${statusColour(epic.status).padEnd(14)}` +
                `  ${bar}  ${String(pct).padStart(3)}%  ` +
                `${chalk.dim(`${done}/${epicStories.length} stories`)}\n`
              )
              process.stdout.write(`  ${chalk.dim('Title:')} ${epic.title}\n`)
              if (epic.description) {
                process.stdout.write(`  ${chalk.dim('Desc: ')} ${epic.description.slice(0, 70)}\n`)
              }
            }

            process.stdout.write('\n')
            break
          }

          // ------------------------------------------------------------------
          case 'add': {
            spinner.stop()
            const nextId = `EPIC-${String(tracking.epics.length + 1).padStart(3, '0')}`

            const answers = await inquirer.prompt<{ title: string; description: string }>([
              {
                type: 'input',
                name: 'title',
                message: `Epic title (${nextId}):`,
                validate: (v: string) => v.trim().length > 0 || 'Title is required',
              },
              {
                type: 'input',
                name: 'description',
                message: 'Short description (optional):',
                default: '',
              },
            ])

            const now = new Date().toISOString()
            await trackingManager.addEpic({
              id:          nextId,
              title:       answers.title.trim(),
              description: answers.description.trim(),
              status:      'backlog',
              storyIds:    [],
              createdAt:   now,
              updatedAt:   now,
            })

            logger.success(`Epic ${nextId} created: ${answers.title.trim()}`)
            void writeLiveContext(projectRoot, config, coordinator)
            break
          }

          // ------------------------------------------------------------------
          case 'update': {
            if (!epicId || !value) {
              logger.error('Usage: aaid epic update <EPIC-ID> <status>')
              logger.error(`Valid statuses: ${VALID_STATUSES.join(' | ')}`)
              process.exit(1)
            }

            const newStatus = value as ItemStatus
            if (!VALID_STATUSES.includes(newStatus)) {
              logger.error(`Invalid status: "${value}". Valid: ${VALID_STATUSES.join(' | ')}`)
              process.exit(1)
            }

            const epic = tracking.epics.find(e => e.id === epicId)
            if (!epic) {
              logger.error(`Epic not found: ${epicId}`)
              process.exit(1)
            }

            await trackingManager.updateEpicStatus(epicId, newStatus)
            logger.success(`Epic ${epicId} status → ${newStatus}`)
            void writeLiveContext(projectRoot, config, coordinator)
            break
          }

          // ------------------------------------------------------------------
          default:
            logger.error(
              `Unknown epic subcommand: "${subcommand}". Valid: list | add | update`
            )
            process.exit(1)
        }
      } catch (err: unknown) {
        spinner.fail('Epic command failed')
        logger.error(err instanceof Error ? err.message : String(err))
        process.exit(1)
      }
    })
}

function progressBar(pct: number, width = 14): string {
  const filled = Math.round((pct / 100) * width)
  const empty  = width - filled
  const colour = pct >= 80 ? chalk.green : pct >= 40 ? chalk.yellow : chalk.red
  return colour('█'.repeat(filled)) + chalk.dim('░'.repeat(empty))
}
