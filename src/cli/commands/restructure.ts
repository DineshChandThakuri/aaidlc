import { Command } from 'commander'
import ora from 'ora'
import path from 'path'
import fs from 'fs-extra'
import { logger } from '../../core/logger.js'

// ---------------------------------------------------------------------------
// Migrates an existing project from the legacy aaid_artifacts/ layout to the
// co-located, versioned layout introduced in v0.7.0.
//
// Legacy → New:
//   planning/<name>.md                        → planning/<name>/<name>.md
//   planning/adrs/                            → planning/architecture/adrs/
//   implementation-artifacts/<id>-<slug>.md   → implementation/<STORY-ID>/story.md
//
// Non-destructive: copies into the new layout, then removes the old file/dir
// only after the copy succeeds. Legacy dated implementation/<date>/ folders are
// left untouched (historical) and only reported.
// ---------------------------------------------------------------------------

// Core planning deliverables that become co-located folders.
const PLANNING_FILES = [
  'project-plan.md', 'roadmap.md', 'brd.md', 'prd.md', 'srs.md',
  'architecture.md', 'competitor-analysis.md', 'gtm.md', 'backlog.md',
  'requirements.md', 'marketing.md', 'threat-model.md',
]

interface MigrationStep {
  from: string
  to: string
}

function storyIdFromFilename(filename: string): string | null {
  // e.g. "STORY-003-user-auth-api.md" → "STORY-003"
  const m = filename.match(/^([A-Za-z]+-\d+)/)
  return m ? m[1] : null
}

async function planMigration(root: string): Promise<MigrationStep[]> {
  const steps: MigrationStep[] = []
  const planningDir = path.join(root, 'aaid_artifacts', 'planning')

  // 1. Flat planning files → planning/<base>/<base>.md
  if (await fs.pathExists(planningDir)) {
    for (const filename of PLANNING_FILES) {
      const from = path.join(planningDir, filename)
      if (await fs.pathExists(from)) {
        const base = filename.replace(/\.md$/, '')
        steps.push({ from, to: path.join(planningDir, base, filename) })
      }
    }

    // 2. planning/adrs/ → planning/architecture/adrs/
    const legacyAdrs = path.join(planningDir, 'adrs')
    if (await fs.pathExists(legacyAdrs)) {
      steps.push({ from: legacyAdrs, to: path.join(planningDir, 'architecture', 'adrs') })
    }
  }

  // 3. implementation-artifacts/<id>-<slug>.md → implementation/<STORY-ID>/story.md
  const legacyImpl = path.join(root, 'aaid_artifacts', 'implementation-artifacts')
  if (await fs.pathExists(legacyImpl)) {
    const entries = await fs.readdir(legacyImpl)
    for (const filename of entries) {
      if (!filename.endsWith('.md')) continue
      const storyId = storyIdFromFilename(filename)
      if (!storyId) continue
      steps.push({
        from: path.join(legacyImpl, filename),
        to:   path.join(root, 'aaid_artifacts', 'implementation', storyId, 'story.md'),
      })
    }
  }

  return steps
}

export function registerRestructureCommand(program: Command): void {
  program
    .command('restructure')
    .description('Migrate aaid_artifacts/ from the legacy flat layout to the v0.7.0 co-located, versioned layout')
    .option('--dry-run', 'Show what would change without moving anything')
    .action(async (opts: { dryRun?: boolean }) => {
      const root    = process.cwd()
      const spinner = ora('Scanning legacy layout…').start()

      try {
        const steps = await planMigration(root)
        spinner.stop()

        if (steps.length === 0) {
          logger.success('Nothing to migrate — already on the new layout (or no artifacts found).')
          return
        }

        process.stdout.write('\n  Planned moves:\n')
        for (const s of steps) {
          const rel = (p: string) => path.relative(root, p).replace(/\\/g, '/')
          process.stdout.write(`    ${rel(s.from)}\n      → ${rel(s.to)}\n`)
        }
        process.stdout.write('\n')

        if (opts.dryRun) {
          logger.info(`Dry run — ${steps.length} move(s) planned. Re-run without --dry-run to apply.`)
          return
        }

        let moved = 0
        for (const s of steps) {
          if (await fs.pathExists(s.to)) {
            logger.warn(`Skipped (target exists): ${path.relative(root, s.to).replace(/\\/g, '/')}`)
            continue
          }
          await fs.ensureDir(path.dirname(s.to))
          await fs.move(s.from, s.to)
          moved++
        }

        // Remove now-empty legacy implementation-artifacts dir
        const legacyImpl = path.join(root, 'aaid_artifacts', 'implementation-artifacts')
        if (await fs.pathExists(legacyImpl)) {
          const remaining = await fs.readdir(legacyImpl)
          if (remaining.length === 0) await fs.remove(legacyImpl)
        }

        logger.success(`Migration complete — ${moved} item(s) moved to the new layout.`)

        // Report legacy dated implementation buckets left in place
        const implDir = path.join(root, 'aaid_artifacts', 'implementation')
        if (await fs.pathExists(implDir)) {
          const dated = (await fs.readdir(implDir)).filter(n => /^\d{4}-\d{2}-\d{2}$/.test(n))
          if (dated.length > 0) {
            logger.info(`Left ${dated.length} legacy dated folder(s) under implementation/ untouched (historical snapshots).`)
          }
        }

        process.stdout.write('\n  Next: run `aaid status` to confirm artifacts are detected.\n\n')
      } catch (err: unknown) {
        spinner.fail('Restructure failed')
        logger.error(err instanceof Error ? err.message : String(err))
        process.exit(1)
      }
    })
}
