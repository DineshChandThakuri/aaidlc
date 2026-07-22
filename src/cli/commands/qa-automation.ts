import { Command } from 'commander'
import ora from 'ora'
import chalk from 'chalk'
import path from 'path'
import fs from 'fs-extra'
import inquirer from 'inquirer'
import { execSync } from 'child_process'
import { logger } from '../../core/logger.js'
import { printWorkflowHint } from '../../core/next-steps.js'
import { checkQaReadiness } from '../../core/qa-readiness.js'
import { scaffoldQaSuite, writeCiWorkflow, registerWorkspaceApp, ensureMcpConfig } from '../../core/qa-scaffold.js'
import { computeQaStatus } from '../../core/qa-status.js'

const DEFAULT_DIR = 'qa-automation'

function bar(pct: number, width = 10): string {
  const filled = Math.round((pct / 100) * width)
  const colour = pct >= 80 ? chalk.green : pct >= 40 ? chalk.yellow : chalk.red
  return colour('█'.repeat(filled)) + chalk.dim('░'.repeat(width - filled))
}

async function resolveSuiteDir(projectRoot: string, dir: string): Promise<string | null> {
  const abs = path.join(projectRoot, dir)
  return (await fs.pathExists(path.join(abs, 'playwright.config.ts'))) ? abs : null
}

export function registerQaAutomationCommand(program: Command): void {
  const qa = program
    .command('qa-automation')
    .alias('qa')
    .description('QA test automation: setup | status | run  (suite lives in qa-automation/)')

  // ── setup ──────────────────────────────────────────────────────────────────
  qa.command('setup')
    .description('Readiness check, then scaffold a Playwright suite + CI + MCP wiring')
    .option('--check', 'Run the readiness check only — no scaffolding')
    .option('--dir <name>', 'Suite directory name', DEFAULT_DIR)
    .option('--skip-install', 'Skip npm/browser installation (heavy download)')
    .option('-y, --yes', 'Accept defaults without prompting')
    .action(async (opts: { check?: boolean; dir: string; skipInstall?: boolean; yes?: boolean }) => {
      const projectRoot = process.cwd()

      // Ask for the app URL up front (used by readiness + .env guidance)
      let baseUrl = 'http://localhost:3000'
      if (!opts.yes && !opts.check) {
        const a = await inquirer.prompt<{ baseUrl: string }>([{
          type: 'input', name: 'baseUrl', message: 'App base URL for E2E tests:', default: baseUrl,
        }])
        baseUrl = a.baseUrl.trim() || baseUrl
      }

      const spinner = ora('Checking readiness…').start()
      const checks = await checkQaReadiness(projectRoot, opts.check ? undefined : baseUrl)
      spinner.stop()

      process.stdout.write('\n' + chalk.bold.white('  QA AUTOMATION READINESS') + '\n')
      process.stdout.write(chalk.dim('  ' + '─'.repeat(56)) + '\n')
      for (const c of checks) {
        const mark = c.passed ? chalk.green('✓') : chalk.red('✕')
        process.stdout.write(`  ${mark} ${c.name.padEnd(22)} ${chalk.dim(c.detail)}\n`)
        if (!c.passed && c.fix) process.stdout.write(`      ${chalk.yellow('fix:')} ${chalk.dim(c.fix)}\n`)
      }
      process.stdout.write('\n')

      const blockers = checks.filter(c => !c.passed && (c.name === 'aaid initialized'))
      if (opts.check) return
      if (blockers.length > 0) {
        logger.error('Fix the blocking item(s) above, then re-run `aaid qa-automation setup`.')
        process.exit(1)
      }
      const warnings = checks.filter(c => !c.passed)
      if (warnings.length > 0 && !opts.yes) {
        const { proceed } = await inquirer.prompt<{ proceed: boolean }>([{
          type: 'confirm', name: 'proceed',
          message: `${warnings.length} check(s) not passing — scaffold anyway?`, default: true,
        }])
        if (!proceed) { logger.info('Setup aborted.'); return }
      }

      // Scaffold
      const setupSpinner = ora(`Scaffolding ${opts.dir}/…`).start()
      const result = await scaffoldQaSuite(projectRoot, opts.dir)
      setupSpinner.succeed(`Suite scaffolded — ${result.created.length} file(s) created${result.skipped.length ? `, ${result.skipped.length} existing kept` : ''}`)

      // Write BASE_URL into .env (developer convenience; .env is gitignored)
      const envPath = path.join(projectRoot, opts.dir, '.env')
      if (!(await fs.pathExists(envPath))) {
        await fs.writeFile(envPath, `BASE_URL=${baseUrl}\n`, 'utf8')
      }

      // CI + workspace app + MCP
      const ci = await writeCiWorkflow(projectRoot, opts.dir)
      logger.info(ci ? 'CI workflow written → .github/workflows/qa-e2e.yml' : 'CI workflow already present — kept')
      const reg = await registerWorkspaceApp(projectRoot, opts.dir)
      if (reg === 'added') logger.info(`Registered "${opts.dir}" as a workspace app (gates + hooks now cover test code)`)
      else if (reg === 'not-workspace') logger.info('Single-app project — pre-commit hook already covers the suite')
      else if (reg === 'exists') logger.info('Workspace app already registered')
      else logger.warn('Could not auto-register the workspace app — add it to aaid.config.yaml apps: manually')
      const mcp = await ensureMcpConfig(projectRoot)
      if (mcp === 'added') logger.info('Playwright MCP wired into .mcp.json — chat agents can drive a browser')
      else if (mcp === 'failed') logger.warn('.mcp.json exists but could not be parsed — add the playwright server manually')

      // Dependencies
      if (!opts.skipInstall) {
        const doInstall = opts.yes || (await inquirer.prompt<{ install: boolean }>([{
          type: 'confirm', name: 'install',
          message: 'Install @playwright/test + Chromium now? (large download)', default: true,
        }])).install
        if (doInstall) {
          try {
            const cwd = path.join(projectRoot, opts.dir)
            execSync('npm install', { cwd, stdio: 'inherit' })
            execSync('npx playwright install chromium', { cwd, stdio: 'inherit' })
          } catch {
            logger.warn('Dependency install failed — run `npm install && npx playwright install chromium` inside the suite dir')
          }
        }
      }

      printWorkflowHint('qa-setup')
    })

  // ── status ─────────────────────────────────────────────────────────────────
  qa.command('status')
    .description('Per-story dashboard: test cases ⇄ automated specs ⇄ last run ⇄ AC coverage')
    .option('--story <id>', 'Detail view for one story')
    .option('--dir <name>', 'Suite directory name', DEFAULT_DIR)
    .option('--json', 'Machine-readable output')
    .action(async (opts: { story?: string; dir: string; json?: boolean }) => {
      const projectRoot = process.cwd()
      const suiteDir = path.join(projectRoot, opts.dir)
      const statuses = await computeQaStatus(projectRoot, suiteDir)

      if (opts.json) { process.stdout.write(JSON.stringify(statuses, null, 2) + '\n'); return }
      if (statuses.length === 0) {
        logger.info('No test plans found. Create one with `aaid test-plan STORY-ID` (or /aaid-test-plan in chat).')
        return
      }

      if (opts.story) {
        const s = statuses.find(x => x.storyId === opts.story)
        if (!s) { logger.error(`No test plan for ${opts.story}`); process.exit(1) }
        process.stdout.write('\n' + chalk.bold.white(`  ${s.storyId} — QA DETAIL`) + '\n')
        process.stdout.write(chalk.dim('  ' + '─'.repeat(56)) + '\n')
        for (const [tc, files] of Object.entries(s.specsByTc)) {
          const failing = s.tcFailing.includes(tc)
          const mark = failing ? chalk.red('✗') : chalk.green('✓')
          process.stdout.write(`  ${mark} ${tc.padEnd(8)} ${chalk.dim(files.join(', '))}\n`)
        }
        const unautomated = s.tcTotal - s.tcAutomated
        if (unautomated > 0) process.stdout.write(chalk.yellow(`  ○ ${unautomated} test case(s) not yet automated\n`))
        for (const g of s.gaps) process.stdout.write(chalk.yellow(`  ⚠ ${g}\n`))
        process.stdout.write('\n')
        return
      }

      process.stdout.write('\n' + chalk.bold.white('  QA AUTOMATION STATUS') + '\n')
      process.stdout.write(chalk.dim('  ' + '─'.repeat(72)) + '\n')
      process.stdout.write(chalk.dim('  Story'.padEnd(16) + 'TCs'.padEnd(7) + 'Automated'.padEnd(12) + 'Failing'.padEnd(10) + 'AC coverage') + '\n')
      let tcTotal = 0, tcAuto = 0, failing = 0
      for (const s of statuses) {
        tcTotal += s.tcTotal; tcAuto += s.tcAutomated; failing += s.tcFailing.length
        const pct = s.acTotal > 0 ? Math.round((s.acCovered / s.acTotal) * 100) : 0
        const failStr = s.tcFailing.length > 0 ? chalk.red(String(s.tcFailing.length)) : chalk.dim('0')
        process.stdout.write(
          `  ${s.storyId.padEnd(14)} ${String(s.tcTotal).padEnd(6)} ${String(s.tcAutomated).padEnd(11)} ${failStr.padEnd(19)} ${bar(pct)} ${String(pct).padStart(3)}% (${s.acCovered}/${s.acTotal})\n`
        )
        for (const g of s.gaps.slice(0, 3)) process.stdout.write(chalk.yellow(`      ⚠ ${g}\n`))
      }
      process.stdout.write(chalk.dim('  ' + '─'.repeat(72)) + '\n')
      process.stdout.write(`  Overall: ${tcAuto}/${tcTotal} test cases automated · ${failing} failing\n`)
      process.stdout.write(chalk.dim('  Automate gaps with /aaid-automate STORY-ID (chat) · details: aaid qa-automation status --story STORY-ID\n\n'))
    })

  // ── run ────────────────────────────────────────────────────────────────────
  qa.command('run')
    .description('Run the suite (wraps `npx playwright test`), scoped by story or smoke tag')
    .option('--story <id>', 'Only specs tagged @<STORY-ID>')
    .option('--smoke', 'Only @smoke specs')
    .option('--project <name>', 'Playwright project (e2e | api)')
    .option('--dir <name>', 'Suite directory name', DEFAULT_DIR)
    .action(async (opts: { story?: string; smoke?: boolean; project?: string; dir: string }) => {
      const projectRoot = process.cwd()
      const suiteDir = await resolveSuiteDir(projectRoot, opts.dir)
      if (!suiteDir) {
        logger.error(`No suite found at ./${opts.dir} — run \`aaid qa-automation setup\` first.`)
        process.exit(1)
      }
      const args: string[] = ['npx', 'playwright', 'test']
      if (opts.story) args.push('--grep', `"@${opts.story}"`)
      else if (opts.smoke) args.push('--grep', '"@smoke"')
      if (opts.project) args.push('--project', opts.project)
      try {
        execSync(args.join(' '), { cwd: suiteDir, stdio: 'inherit' })
        logger.success('Suite passed. Dashboard: aaid qa-automation status')
      } catch {
        logger.error('Suite failed — see report above. Investigate with /aaid-automate "fix failing specs" in chat.')
        process.exit(1)
      }
    })
}
