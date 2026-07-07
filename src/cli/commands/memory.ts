import { Command } from 'commander'
import chalk from 'chalk'
import { appendMemory, readMemory, MEMORY_TYPES, type MemoryType } from '../../core/memory-writer.js'
import { logger } from '../../core/logger.js'

export function registerMemoryCommand(program: Command): void {
  // ── aaid remember <note...> — append a learning to .aaid/memory.md ──────────
  program
    .command('remember <note...>')
    .description('Record a learning to .aaid/memory.md (persists across sessions)')
    .option(
      '-t, --type <type>',
      `Entry type: ${MEMORY_TYPES.join(' | ')}`,
      'note'
    )
    .action(async (noteParts: string[], opts: { type: string }) => {
      const type = opts.type as MemoryType
      if (!MEMORY_TYPES.includes(type)) {
        logger.error(`Unknown type "${opts.type}". Valid: ${MEMORY_TYPES.join(', ')}`)
        process.exit(1)
      }

      const note = noteParts.join(' ').trim()
      if (!note) {
        logger.error('Nothing to remember — provide a note.')
        process.exit(1)
      }

      try {
        await appendMemory(process.cwd(), type, note)
        logger.success(`Remembered (${type}) → .aaid/memory.md`)
      } catch (err: unknown) {
        logger.error(err instanceof Error ? err.message : String(err))
        process.exit(1)
      }
    })

  // ── aaid memory — print the accumulated memory ──────────────────────────────
  program
    .command('memory')
    .description('Show accumulated project memory (.aaid/memory.md)')
    .action(async () => {
      try {
        const content = await readMemory(process.cwd())
        if (!content) {
          logger.info('No memory yet. Add one with `aaid remember "<note>" -t <type>`.')
          return
        }
        process.stdout.write('\n' + content + '\n')
        process.stdout.write(chalk.dim('  Add more with `aaid remember "<note>" -t decision|gotcha|pattern|domain|note`\n\n'))
      } catch (err: unknown) {
        logger.error(err instanceof Error ? err.message : String(err))
        process.exit(1)
      }
    })
}
