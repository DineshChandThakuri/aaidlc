import { Command } from 'commander'
import ora from 'ora'
import { loadConfig } from '../../core/config-loader.js'
import { StateCoordinator } from '../../core/state-coordinator.js'
import { writeLiveContext } from '../../core/context-writer.js'
import { logger } from '../../core/logger.js'

// ---------------------------------------------------------------------------
// `aaid sync` — regenerate the human/agent-readable projections from the
// machine source of truth (.aaid/state.json), WITHOUT changing any state.
//
// CLI state commands (sprint/story/gate/epic) already refresh these as a side
// effect. Chat commands edit state.json directly and do NOT, so this command
// lets a chat-driven change (or a manual state edit) reconcile the projections:
//   - aaid_artifacts/sprint-status.yaml
//   - aaid_artifacts/implementation/<STORY-ID>/story.md
//   - .aaid/context.md  (and the @-import line in CLAUDE.md)
// ---------------------------------------------------------------------------

export function registerSyncCommand(program: Command): void {
  program
    .command('sync')
    .description('Regenerate sprint-status.yaml, per-story files, and .aaid/context.md from .aaid/state.json (no state change)')
    .action(async () => {
      const spinner = ora('Syncing projections from state…').start()
      try {
        const config      = await loadConfig()
        const projectRoot = process.cwd()
        const coordinator = new StateCoordinator(projectRoot)

        // Validate state up front so a missing/corrupt state.json is a real
        // error (writeLiveContext itself is best-effort and stays silent).
        await coordinator.load()
        await writeLiveContext(projectRoot, config, coordinator)

        spinner.succeed('Projections synced from .aaid/state.json')
        process.stdout.write(
          '  Refreshed: .aaid/context.md · aaid_artifacts/sprint-status.yaml · aaid_artifacts/implementation/<STORY-ID>/story.md\n'
        )
      } catch (err: unknown) {
        spinner.fail('Sync failed')
        logger.error(err instanceof Error ? err.message : String(err))
        process.exit(1)
      }
    })
}
