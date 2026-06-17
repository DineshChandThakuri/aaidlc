import chalk from 'chalk'
import type { GateResult } from '../types/gate.types.js'

const stderr = (msg: string): void => { process.stderr.write(msg + '\n') }

export const logger = {
  info(msg: string): void {
    stderr(chalk.cyan('  info ') + msg)
  },
  success(msg: string): void {
    stderr(chalk.green('  ✓    ') + msg)
  },
  warn(msg: string): void {
    stderr(chalk.yellow('  warn ') + msg)
  },
  error(msg: string): void {
    stderr(chalk.red('  ✗    ') + msg)
  },
  agent(name: string, task?: string): void {
    const label = task ? `${name} [${task}]` : name
    stderr('\n' + chalk.bold.blue('◆ agent: ') + chalk.bold(label))
    stderr(chalk.blue('─'.repeat(60)))
  },
  skill(name: string): void {
    stderr('\n' + chalk.bold.magenta('◆ skill: ') + chalk.bold(name))
    stderr(chalk.magenta('─'.repeat(60)))
  },
  gate(result: GateResult): void {
    if (result.passed) {
      stderr(chalk.bold.green(`\n  ✓ GATE PASSED: ${result.gate}`))
      for (const e of result.evidence.filter(ev => ev.passed)) {
        stderr(chalk.green(`    ✓ ${e.check}: ${e.detail}`))
      }
    } else {
      stderr(chalk.bold.red(`\n  ✗ GATE FAILED: ${result.gate}`))
      stderr(chalk.red(`    Reason: ${result.reason ?? 'see evidence below'}`))
      for (const e of result.evidence.filter(ev => !ev.passed)) {
        stderr(chalk.red(`    ✗ ${e.check} [${e.severity}]: ${e.detail}`))
        for (const r of e.remediation ?? []) {
          stderr(chalk.yellow(`      → ${r}`))
        }
      }
    }
  },
  phase(name: string): void {
    stderr('\n' + chalk.bold.white('━━ phase: ') + chalk.bold.white(name.toUpperCase()) + '\n')
  },
  stream(text: string): void {
    process.stderr.write(text)
  },
}
