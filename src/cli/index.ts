#!/usr/bin/env node

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Command } from 'commander'
import { registerInitCommand } from './commands/init.js'
import { registerRunCommand } from './commands/run.js'
import { registerGateCommand } from './commands/gate.js'
import { registerSkillCommand } from './commands/skill.js'
import { registerStatusCommand } from './commands/status.js'
import { registerSprintCommand } from './commands/sprint.js'
import { registerStandupCommand } from './commands/standup.js'
import { registerEpicCommand } from './commands/epic.js'
import { registerMigrateCommand } from './commands/migrate.js'
import { registerRestructureCommand } from './commands/restructure.js'
import { registerRoadmapCommand } from './commands/roadmap.js'
import { registerMemoryCommand } from './commands/memory.js'
import { registerReviewCommand } from './commands/review.js'
import { registerTestPlanCommand } from './commands/test-plan.js'
import { registerQaAutomationCommand } from './commands/qa-automation.js'
import { registerSyncCommand } from './commands/sync.js'
import { registerContextCommand } from './commands/context.js'
import { registerIndexCommand } from './commands/codeindex.js'
import { registerCommitCommand, registerAttributeCommand } from './commands/commit.js'
import { registerReportCommand } from './commands/report.js'
import { registerNoteWriteCommand } from './commands/note-write.js'
import { registerPrCommand } from './commands/pr.js'

// Read version from package.json so it never drifts from the published release.
// At runtime this file is dist/cli/index.js, so package.json is two levels up.
const { version } = JSON.parse(
  readFileSync(join(__dirname, '../../package.json'), 'utf8')
) as { version: string }

const program = new Command()

program
  .name('aaid')
  .description('Agentic AI Development Life Cycle — specialized agents, quality gates, multi-LLM support')
  .version(version)

registerInitCommand(program)
registerCommitCommand(program)
registerAttributeCommand(program)
registerNoteWriteCommand(program)
registerReportCommand(program)
registerPrCommand(program)
registerRunCommand(program)
registerGateCommand(program)
registerSkillCommand(program)
registerStatusCommand(program)
registerSprintCommand(program)
registerStandupCommand(program)
registerEpicCommand(program)
registerMigrateCommand(program)
registerRestructureCommand(program)
registerRoadmapCommand(program)
registerMemoryCommand(program)
registerReviewCommand(program)
registerTestPlanCommand(program)
registerQaAutomationCommand(program)
registerSyncCommand(program)
registerContextCommand(program)
registerIndexCommand(program)

program.parseAsync(process.argv).catch(err => {
  console.error(err instanceof Error ? err.message : String(err))
  process.exit(1)
})
