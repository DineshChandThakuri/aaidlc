import { Command } from 'commander'
import ora from 'ora'
import path from 'path'
import fs from 'fs-extra'
import { logger } from '../../core/logger.js'
import {
  extractRoadmapData,
  injectGantt,
  renderGanttMermaid,
  renderRoadmapHtml,
  RoadmapDataError,
} from '../../core/roadmap-renderer.js'

// ---------------------------------------------------------------------------
// Re-renders both roadmap views from the `roadmap-data` yaml block already in
// roadmap.md. No model call, no API key — dates slip constantly, and redrawing a
// timeline should not cost a generation. Generation itself lives in
// `aaid run pm --task roadmap`; this is the maintenance loop for it.
// ---------------------------------------------------------------------------

interface RoadmapCliOptions {
  app?: string
}

function roadmapDir(projectRoot: string): string {
  return path.join(projectRoot, 'aaid_artifacts', 'planning', 'roadmap')
}

export function registerRoadmapCommand(program: Command): void {
  program
    .command('roadmap')
    .description('Re-render roadmap.md (gantt) and roadmap.html from the roadmap-data block — no AI call')
    .option('--app <name>', 'Workspace mode: re-render the roadmap inside this app directory')
    .action(async (options: RoadmapCliOptions) => {
      const projectRoot = options.app ? path.resolve(process.cwd(), options.app) : process.cwd()
      const dir = roadmapDir(projectRoot)
      const mdPath = path.join(dir, 'roadmap.md')
      const htmlPath = path.join(dir, 'roadmap.html')

      if (!(await fs.pathExists(mdPath))) {
        logger.error(`No roadmap found at ${path.relative(process.cwd(), mdPath) || mdPath}`)
        logger.info('Generate one first:  aaid run pm --task roadmap    (or /aaid-roadmap in chat)')
        process.exitCode = 1
        return
      }

      const spinner = ora('Re-rendering roadmap…').start()

      try {
        const md = await fs.readFile(mdPath, 'utf8')
        const data = extractRoadmapData(md)
        const withGantt = injectGantt(md, renderGanttMermaid(data))
        const html = renderRoadmapHtml(data, {
          today: new Date().toISOString().slice(0, 10),
        })

        if (withGantt !== md) await fs.outputFile(mdPath, withGantt, 'utf8')
        await fs.outputFile(htmlPath, html, 'utf8')

        spinner.succeed(
          `Roadmap re-rendered — ${data.items.length} items, ${data.milestones.length} milestones, ` +
            `${data.tracks.length} tracks (${data.start} → ${data.end})`
        )
        logger.info(`  ${path.relative(projectRoot, mdPath)}`)
        logger.info(`  ${path.relative(projectRoot, htmlPath)}`)
      } catch (err) {
        spinner.fail('Roadmap re-render failed')
        if (err instanceof RoadmapDataError) {
          logger.error(err.message)
          logger.info(
            'The yaml block under `<!-- roadmap-data -->` in roadmap.md is the source of truth for both views.'
          )
        } else {
          logger.error(err instanceof Error ? err.message : String(err))
        }
        process.exitCode = 1
      }
    })
}
