import { Command } from 'commander'
import ora from 'ora'
import chalk from 'chalk'
import { loadConfig } from '../../core/config-loader.js'
import { StateCoordinator } from '../../core/state-coordinator.js'
import { ContextManager } from '../../core/context-manager.js'
import { GateRunner } from '../../core/gate-runner.js'
import { writeLiveContext } from '../../core/context-writer.js'
import { logger } from '../../core/logger.js'
import { printWorkflowHint } from '../../core/next-steps.js'
import { isWorkspace, getApp } from '../../types/config.types.js'
import { DesignReviewGate } from '../../gates/design-review.gate.js'
import { UxReviewGate } from '../../gates/ux-review.gate.js'
import { CodeStandardsGate } from '../../gates/code-standards.gate.js'
import { TestCoverageGate } from '../../gates/test-coverage.gate.js'
import { SecurityScanGate } from '../../gates/security-scan.gate.js'
import type { GateBypass } from '../../types/agent.types.js'
import type { GateResult } from '../../types/gate.types.js'

// ---------------------------------------------------------------------------
// Valid gate names
// ---------------------------------------------------------------------------

const GATE_NAMES = ['design-review', 'ux-review', 'code-standards', 'test-coverage', 'security-scan'] as const
type GateName = typeof GATE_NAMES[number] | 'all'

// ---------------------------------------------------------------------------
// Shared: build a gate runner with all gates + active bypasses loaded
// ---------------------------------------------------------------------------

async function buildRunner(coordinator: StateCoordinator): Promise<GateRunner> {
  await coordinator.load()
  const runner = new GateRunner()
  runner.register(new DesignReviewGate())
  runner.register(new UxReviewGate())
  runner.register(new CodeStandardsGate())
  runner.register(new TestCoverageGate())
  runner.register(new SecurityScanGate())
  runner.setBypasses(coordinator.getActiveBypasses())
  return runner
}

// ---------------------------------------------------------------------------
// Register
// ---------------------------------------------------------------------------

export function registerGateCommand(program: Command): void {
  const gateCmd = program
    .command('gate')
    .description('Quality gate operations: run | skip | list-bypasses')

  // ── gate run <name> ────────────────────────────────────────────────────────
  gateCmd
    .command('run <name>')
    .description('Run a quality gate: design-review | ux-review | code-standards | test-coverage | security-scan | all')
    .option('--staged', 'Scan only git-staged files (used by pre-commit hook; only code-standards and security-scan support this)')
    .option('--app <name>', 'Target a specific app/service in workspace mode (scopes file scanning and language rules)')
    .action(async (name: string, opts: { staged?: boolean; app?: string }) => {
      const staged   = opts.staged ?? false
      const gateName = name as GateName

      if (gateName !== 'all' && !GATE_NAMES.includes(gateName as typeof GATE_NAMES[number])) {
        logger.error(
          `Unknown gate: "${name}". Valid gates: ${[...GATE_NAMES, 'all'].join(' | ')}`
        )
        process.exit(1)
      }

      const spinner = ora('Loading config…').start()

      try {
        let config = await loadConfig()
        spinner.succeed('Config loaded')

        // ── Workspace --app handling ─────────────────────────────────────────
        let appPath: string | undefined
        if (opts.app) {
          if (!isWorkspace(config)) {
            logger.error('--app requires workspace mode (workspace: true in aaid.config.yaml)')
            process.exit(1)
          }
          const app = getApp(config, opts.app)
          if (!app) {
            const names = (config.apps ?? []).map(a => a.name).join(', ')
            logger.error(`App "${opts.app}" not found. Available apps: ${names}`)
            process.exit(1)
          }
          // Override project-level language/framework with the app's values
          config = {
            ...config,
            project: { ...config.project, language: app.language, framework: app.framework },
          }
          appPath = app.path
          // For non-staged full scans, run gates from within the app directory
          if (!staged) {
            const path = await import('path')
            process.chdir(path.default.resolve(process.cwd(), app.path))
          }
        }
        // ────────────────────────────────────────────────────────────────────

        spinner.start('Loading state…')
        const projectRoot = process.cwd()
        const coordinator = new StateCoordinator(projectRoot)
        const contextManager = new ContextManager(coordinator)
        const envelope = await contextManager.loadContext(config)
        spinner.succeed('State loaded')

        const runner = await buildRunner(coordinator)

        let anyBlockingFailure = false
        // Collected so gate history is written once, after the run, rather than
        // mutating state per gate. Until 2.1.0 these results were computed and
        // then thrown away: only the `aaid run <agent>` orchestrator recorded
        // them, so a standalone `aaid gate run` left `AAID-Gates` empty on the
        // commit and the gate-pass column blank in every report.
        const recorded: GateResult[] = []

        if (gateName === 'all') {
          // In staged mode, only run the two file-based gates
          const gatesToRun = staged
            ? (['code-standards', 'security-scan'] as GateName[])
            : (GATE_NAMES as unknown as GateName[])

          spinner.stop()
          for (const gName of gatesToRun) {
            const result = await runner.run(gName, envelope, config, staged, appPath)
            recorded.push(result)
            if (!result.passed && result.blocking) anyBlockingFailure = true
          }
          if (anyBlockingFailure) {
            logger.error('One or more blocking gates failed.')
          } else {
            logger.success(staged ? 'Staged gate checks passed.' : 'All gates passed.')
            if (!staged) printWorkflowHint('gate-pass-all')
          }
        } else {
          spinner.stop()
          const result = await runner.run(gateName, envelope, config, staged, appPath)
          recorded.push(result)
          if (!result.passed && result.blocking) {
            anyBlockingFailure = true
            logger.error(`Gate "${gateName}" failed (blocking).`)
          } else if (!result.passed) {
            logger.warn(`Gate "${gateName}" failed (non-blocking).`)
          } else {
            logger.success(`Gate "${gateName}" passed.`)
          }
        }

        // Persist gate history so the result reaches the commit trailer and the
        // reports. Failures are recorded too — a report that only ever saw passes
        // would make the gate-pass rate meaningless.
        if (recorded.length > 0) {
          try {
            await coordinator.mutate(state => {
              for (const result of recorded) {
                const stamped: GateResult = { ...result, scope: staged ? 'staged' : 'full' }
                state.sdlc.gates.lastRun[result.gate] = result.timestamp
                state.sdlc.gates.results[result.gate] = stamped
              }
            })
          } catch (err: unknown) {
            // Never turn a passing gate run into a failure over bookkeeping: the
            // exit code must keep reflecting the gates, not the state write.
            logger.warn(
              `Gates ran, but recording the result failed — this run will not appear in reports. ` +
              `${err instanceof Error ? err.message : String(err)}`
            )
          }
        }

        void writeLiveContext(process.cwd(), config, coordinator)
        if (anyBlockingFailure) process.exit(1)
      } catch (err: unknown) {
        spinner.fail('Gate run failed')
        logger.error(err instanceof Error ? err.message : String(err))
        process.exit(1)
      }
    })

  // ── gate skip <name> ───────────────────────────────────────────────────────
  gateCmd
    .command('skip <name>')
    .description('Bypass a gate with an audit trail recorded in .aaid/state.json')
    .requiredOption('-r, --reason <reason>', 'Why this gate is being bypassed (required)')
    .option('-e, --expires <date>', 'Bypass expiry date in YYYY-MM-DD format (omit = permanent)')
    .action(async (name: string, opts: { reason: string; expires?: string }) => {
      const skippable = [...GATE_NAMES, 'adversarial-review']
      if (!skippable.includes(name as typeof skippable[number])) {
        logger.error(`Unknown gate: "${name}". Valid gates: ${skippable.join(' | ')}`)
        process.exit(1)
      }

      // Validate expiry date format if provided
      if (opts.expires) {
        const dateRegex = /^\d{4}-\d{2}-\d{2}$/
        if (!dateRegex.test(opts.expires) || isNaN(Date.parse(opts.expires))) {
          logger.error('--expires must be a valid date in YYYY-MM-DD format')
          process.exit(1)
        }
        if (new Date(opts.expires) <= new Date()) {
          logger.error('--expires must be a future date')
          process.exit(1)
        }
      }

      const spinner = ora('Recording gate bypass…').start()

      try {
        const coordinator = new StateCoordinator(process.cwd())

        const bypass: GateBypass = {
          gate:       name,
          reason:     opts.reason,
          bypassedAt: new Date().toISOString(),
          ...(opts.expires ? { expiresAt: opts.expires } : {}),
        }

        await coordinator.addBypass(bypass)
        spinner.succeed(`Gate bypass recorded`)
        const bypassConfig = await loadConfig()
        void writeLiveContext(process.cwd(), bypassConfig, coordinator)

        process.stdout.write('\n')
        process.stdout.write(chalk.yellow(`  ⚠  Gate "${name}" is now bypassed\n`))
        process.stdout.write(chalk.dim(`     Reason:    ${opts.reason}\n`))
        process.stdout.write(chalk.dim(`     Bypassed:  ${new Date(bypass.bypassedAt).toLocaleString()}\n`))
        if (opts.expires) {
          process.stdout.write(chalk.dim(`     Expires:   ${opts.expires}\n`))
        } else {
          process.stdout.write(chalk.dim(`     Expires:   never (no --expires given)\n`))
        }
        process.stdout.write('\n')
        process.stdout.write(chalk.dim('  Bypass is visible in `aaid status` and recorded in .aaid/state.json\n\n'))
      } catch (err: unknown) {
        spinner.fail('Failed to record bypass')
        logger.error(err instanceof Error ? err.message : String(err))
        process.exit(1)
      }
    })

  // ── gate list-bypasses ─────────────────────────────────────────────────────
  gateCmd
    .command('list-bypasses')
    .description('List all gate bypasses (active and expired)')
    .action(async () => {
      try {
        const coordinator = new StateCoordinator(process.cwd())
        const state = await coordinator.load()
        const bypasses = state.gate_bypasses

        if (bypasses.length === 0) {
          process.stdout.write(chalk.dim('\n  No gate bypasses recorded.\n\n'))
          return
        }

        const now = new Date()
        process.stdout.write('\n')
        process.stdout.write(chalk.bold.white('  GATE BYPASSES\n'))
        process.stdout.write(chalk.dim('  ' + '─'.repeat(60) + '\n'))

        for (const b of bypasses) {
          const isActive = !b.expiresAt || new Date(b.expiresAt) > now
          const statusLabel = isActive
            ? chalk.yellow('ACTIVE')
            : chalk.dim('EXPIRED')

          process.stdout.write(`\n  ${statusLabel}  ${chalk.bold(b.gate)}\n`)
          process.stdout.write(chalk.dim(`    Reason:    ${b.reason}\n`))
          process.stdout.write(chalk.dim(`    Bypassed:  ${new Date(b.bypassedAt).toLocaleString()}\n`))
          process.stdout.write(chalk.dim(`    Expires:   ${b.expiresAt ?? 'never'}\n`))
        }

        process.stdout.write('\n')
      } catch (err: unknown) {
        logger.error(err instanceof Error ? err.message : String(err))
        process.exit(1)
      }
    })
}
