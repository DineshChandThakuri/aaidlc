import { Command } from 'commander'
import ora from 'ora'
import chalk from 'chalk'
import path from 'path'
import fs from 'fs-extra'
import inquirer from 'inquirer'
import { loadConfig } from '../../core/config-loader.js'
import { stackLabel, isWorkspace, type AaidConfig, type WorkspaceApp } from '../../types/config.types.js'
import { logger } from '../../core/logger.js'
import { exportContextPack, type Audience, type ExportSource } from '../../core/context-export.js'

const AUDIENCES: Audience[] = ['ba', 'dev', 'all']

interface ExportOpts {
  audience: string
  out: string
  app: string[]
  allApps?: boolean
  yes?: boolean
}

/** Probe each configured app: does its path exist, and does it have artifacts? */
async function probeApps(
  projectRoot: string,
  apps: WorkspaceApp[]
): Promise<Array<{ app: WorkspaceApp; exists: boolean; hasArtifacts: boolean }>> {
  return Promise.all(apps.map(async app => {
    const dir = path.resolve(projectRoot, app.path)
    const exists = await fs.pathExists(dir)
    const hasArtifacts = exists && (await fs.pathExists(path.join(dir, 'aaid_artifacts')))
    return { app, exists, hasArtifacts }
  }))
}

/** Decide which app names to include, from flags or an interactive checklist. */
async function selectApps(
  projectRoot: string,
  config: AaidConfig,
  opts: ExportOpts
): Promise<string[]> {
  const apps = config.apps ?? []
  const names = apps.map(a => a.name)

  // Explicit --app narrows to a named subset.
  if (opts.app.length > 0) {
    const unknown = opts.app.filter(n => !names.includes(n))
    if (unknown.length > 0) {
      logger.warn(`Unknown app(s): ${unknown.join(', ')}. Valid apps: ${names.join(', ')}`)
    }
    const valid = opts.app.filter(n => names.includes(n))
    if (valid.length === 0) {
      logger.error('No valid apps selected via --app. Aborting.')
      process.exit(1)
    }
    return valid
  }

  // --all-apps / --yes, or a non-interactive shell → include everything.
  if (opts.allApps || opts.yes || !process.stdout.isTTY) {
    if (!process.stdout.isTTY && !opts.allApps && !opts.yes) {
      process.stdout.write(chalk.dim('  Non-interactive shell — including all apps (use --app to narrow).\n'))
    }
    return names
  }

  // Interactive checklist: all apps with artifacts pre-checked; unselect to skip.
  const probed = await probeApps(projectRoot, apps)
  const choices = probed.map(p => ({
    name: !p.exists
      ? `${p.app.name}  ${chalk.red(`(path not found: ${p.app.path})`)}`
      : p.hasArtifacts
        ? `${p.app.name}  ${chalk.dim(p.app.path)}`
        : `${p.app.name}  ${chalk.yellow('(no artifacts found)')}`,
    value: p.app.name,
    checked: p.hasArtifacts,
  }))

  const { selected } = await inquirer.prompt<{ selected: string[] }>([{
    type: 'checkbox',
    name: 'selected',
    message: 'Apps to include (product context is always included):',
    choices,
  }])
  return selected
}

export function registerContextCommand(program: Command): void {
  const ctx = program
    .command('context')
    .description('Portable context packs for sharing project context outside the repo (Claude Project, bot, onboarding)')

  ctx.command('export')
    .description('Bundle project context into a shareable pack (+ Story Assistant instructions) — no state change, no API key')
    .option('-a, --audience <who>', `who it's for: ${AUDIENCES.join(' | ')}`, 'ba')
    .option('--out <dir>', 'output directory (relative to project root)', 'aaid_artifacts/exports')
    .option('--app <name>', 'workspace: include only this app (repeatable; comma-separated)',
      (val: string, acc: string[]) => acc.concat(val.split(',').map(s => s.trim()).filter(Boolean)),
      [] as string[])
    .option('--all-apps', 'workspace: include every app without prompting')
    .option('-y, --yes', 'skip the app-selection prompt (include all apps)')
    .action(async (opts: ExportOpts) => {
      const audience = opts.audience.toLowerCase() as Audience
      if (!AUDIENCES.includes(audience)) {
        logger.error(`Unknown audience "${opts.audience}". Valid: ${AUDIENCES.join(', ')}`)
        process.exit(1)
      }

      try {
        const config      = await loadConfig()
        const projectRoot = process.cwd()
        const today       = new Date().toISOString().slice(0, 10)

        // ── Build the list of sources to bundle ──────────────────────────────
        let sources: ExportSource[]
        if (!isWorkspace(config)) {
          sources = [{ label: '', baseDir: projectRoot }]
        } else {
          const selectedNames = await selectApps(projectRoot, config, opts)
          const apps = config.apps ?? []

          // Product context is always included.
          sources = [{ label: 'Product', baseDir: projectRoot }]

          for (const name of selectedNames) {
            const app = apps.find(a => a.name === name)
            if (!app) continue
            const baseDir = path.resolve(projectRoot, app.path)
            if (!(await fs.pathExists(baseDir))) {
              // Loud, actionable — this is almost always a typo in apps[].path.
              logger.warn(`App "${name}": path "${app.path}" not found — check aaid.config.yaml apps[].path. Skipping.`)
              continue
            }
            if (!(await fs.pathExists(path.join(baseDir, 'aaid_artifacts')))) {
              logger.warn(`App "${name}": no aaid_artifacts/ at ${app.path} — nothing to include from it.`)
            }
            sources.push({ label: name, baseDir })
          }
        }

        // ── Assemble ─────────────────────────────────────────────────────────
        const spinner = ora('Assembling context pack…').start()
        const result = await exportContextPack(projectRoot, {
          audience,
          outDir: opts.out,
          projectName: config.project.name,
          stack: stackLabel(config),
          today,
          sources,
        })

        const rel = (p: string): string => path.relative(projectRoot, p).replace(/\\/g, '/')
        spinner.succeed(`Context pack written → ${rel(result.packPath)}`)
        if (result.instructionsPath) {
          process.stdout.write(`  ${chalk.dim('Story Assistant instructions →')} ${rel(result.instructionsPath)}\n`)
        }

        if (result.included.length > 0) {
          process.stdout.write(`  ${chalk.green('Included:')} ${chalk.dim(result.included.join(', '))}\n`)
        }
        if (result.missing.length > 0) {
          process.stdout.write(`  ${chalk.yellow('Not found (skipped):')} ${chalk.dim(result.missing.join(', '))}\n`)
        }

        process.stdout.write('\n')
        if (audience === 'ba' || audience === 'all') {
          process.stdout.write(chalk.dim('  Next: create a Claude Project, upload the pack as knowledge, paste story-assistant-instructions.md\n'))
          process.stdout.write(chalk.dim('        as its instructions — then BAs draft app-aware stories in the browser.\n'))
        }
        process.stdout.write(chalk.dim('  Keep it fresh: re-run on design changes, or wire `aaid context export --all-apps` into CI on merge to main.\n\n'))
      } catch (err: unknown) {
        logger.error(err instanceof Error ? err.message : String(err))
        process.exit(1)
      }
    })
}
