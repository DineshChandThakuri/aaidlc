#!/usr/bin/env node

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
import { registerMemoryCommand } from './commands/memory.js'
import { registerReviewCommand } from './commands/review.js'
import { registerIndexCommand } from './commands/codeindex.js'

const program = new Command()

program
  .name('aaid')
  .description('Agentic AI Development Life Cycle — specialized agents, quality gates, multi-LLM support')
  .version('1.2.0')

registerInitCommand(program)
registerRunCommand(program)
registerGateCommand(program)
registerSkillCommand(program)
registerStatusCommand(program)
registerSprintCommand(program)
registerStandupCommand(program)
registerEpicCommand(program)
registerMigrateCommand(program)
registerRestructureCommand(program)
registerMemoryCommand(program)
registerReviewCommand(program)
registerIndexCommand(program)

program.parseAsync(process.argv).catch(err => {
  console.error(err instanceof Error ? err.message : String(err))
  process.exit(1)
})
