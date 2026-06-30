import { Command } from 'commander'
import ora from 'ora'
import chalk from 'chalk'
import path from 'path'
import { loadConfig } from '../../core/config-loader.js'
import {
  buildIndex,
  incrementalUpdate,
  generateRepomap,
  saveIndex,
  loadIndex,
  saveRepomap,
  checkStaleness,
} from '../../core/indexer.js'

function formatAge(hours: number): string {
  if (hours < 1) return 'less than 1 hour'
  if (hours < 24) return `${Math.round(hours)} hour${Math.round(hours) !== 1 ? 's' : ''}`
  const days = Math.round(hours / 24)
  return `${days} day${days !== 1 ? 's' : ''}`
}

export function registerIndexCommand(program: Command): void {
  program
    .command('index')
    .description('Build a codebase symbol index and dependency graph for efficient agent context')
    .option('--full', 'Force a full rebuild even if an index already exists')
    .option('--status', 'Show index stats and staleness without rebuilding')
    .action(async (opts: { full?: boolean; status?: boolean }) => {
      const projectRoot = process.cwd()

      let projectName = path.basename(projectRoot)
      let language = 'unknown'
      try {
        const cfg = await loadConfig(projectRoot)
        projectName = cfg.project?.name ?? projectName
        language = cfg.project?.language ?? language
      } catch { /* no config — proceed with defaults */ }

      // ── --status ────────────────────────────────────────────────────────────
      if (opts.status) {
        const existing = await loadIndex(projectRoot)
        if (!existing) {
          console.log(chalk.yellow('\n  No codebase index found. Run `aaid index` to build one.\n'))
          return
        }
        const { stale, modifiedCount, ageHours } = await checkStaleness(projectRoot, existing)
        console.log('')
        console.log(chalk.bold('  Codebase index'))
        console.log(`  Built:     ${formatAge(ageHours)} ago`)
        console.log(`  Files:     ${existing.fileCount} source files indexed`)
        console.log(`  Language:  ${language}`)
        console.log(`  Location:  .aaid/codeindex.json + .aaid/repomap.md`)
        if (modifiedCount > 0) {
          console.log(chalk.yellow(`  ⚠  ${modifiedCount} file(s) modified since last index`))
        } else {
          console.log(chalk.green('  ✓  Index is current'))
        }
        if (stale) console.log(chalk.dim('\n  Run `aaid index` to refresh.\n'))
        else console.log('')
        return
      }

      // ── build / incremental update ──────────────────────────────────────────
      const existing = opts.full ? null : await loadIndex(projectRoot)
      const isIncremental = existing !== null

      const spinner = ora(isIncremental
        ? 'Updating codebase index (incremental)…'
        : 'Building codebase index…'
      ).start()

      let lastFile = ''
      const onProgress = (file: string, current: number, total: number) => {
        lastFile = file
        spinner.text = isIncremental
          ? `Scanning changes: ${file}`
          : `Indexing [${current}/${total}]: ${file}`
      }

      try {
        const index = isIncremental
          ? await incrementalUpdate(projectRoot, existing!, onProgress)
          : await buildIndex(projectRoot, onProgress)

        void lastFile // suppress unused warning

        spinner.text = 'Generating repomap…'
        const repomap = generateRepomap(index, projectName, language)

        await saveIndex(projectRoot, index)
        await saveRepomap(projectRoot, repomap)

        spinner.succeed(
          `Codebase index ${isIncremental ? 'updated' : 'built'}: ` +
          `${index.fileCount} files · .aaid/codeindex.json · .aaid/repomap.md`
        )

        // Dep graph summary
        const withDeps = Object.values(index.files).filter(f => f.localDeps.length > 0).length
        const mostImported = Object.entries(index.reverseDeps)
          .sort(([, a], [, b]) => b.length - a.length)
          .slice(0, 3)
          .map(([f, deps]) => `${path.basename(f)} (${deps.length})`)

        if (mostImported.length > 0) {
          console.log(chalk.dim(`\n  Dependency graph: ${withDeps} files have local deps`))
          console.log(chalk.dim(`  Most imported:    ${mostImported.join(', ')}`))
        }

        console.log(chalk.dim('\n  Agents will use this index automatically on the next run.'))
        console.log(chalk.dim('  Re-run `aaid index` after significant code changes.\n'))
      } catch (err) {
        spinner.fail(`Index failed: ${err instanceof Error ? err.message : String(err)}`)
        process.exit(1)
      }
    })
}
