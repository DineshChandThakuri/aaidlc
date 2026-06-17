import { execSync } from 'child_process'
import fs from 'fs-extra'
import path from 'path'
import { BaseGate } from './base.gate.js'
import type { ContextEnvelope } from '../types/agent.types.js'
import type { AaidConfig, StackType } from '../types/config.types.js'
import type { GateResult, GateEvidence } from '../types/gate.types.js'

const BANNED_PATTERNS: Record<string, Array<{ pattern: RegExp; reason: string }>> = {
  typescript: [
    { pattern: /:\s*any\b/,          reason: 'Use unknown or a specific type instead of any' },
    { pattern: /\/\/ @ts-ignore/,    reason: 'Fix the type error instead of suppressing it' },
    { pattern: /\beval\s*\(/,        reason: 'eval() is a security risk' },
    { pattern: /SELECT\s+\*/i,       reason: 'SELECT * over-fetches — specify only required columns' },
  ],
  react: [
    { pattern: /:\s*any\b/,          reason: 'Use unknown or a specific type' },
    { pattern: /dangerouslySetInnerHTML/,reason: 'XSS risk — sanitise content first' },
    { pattern: /\beval\s*\(/,        reason: 'eval() is a security risk' },
  ],
  vue: [
    { pattern: /:\s*any\b/,          reason: 'Use unknown or a specific type' },
    { pattern: /v-html\s*=/,         reason: 'XSS risk — sanitise content first' },
    { pattern: /\beval\s*\(/,        reason: 'eval() is a security risk' },
  ],
  python: [
    { pattern: /\beval\s*\(/,        reason: 'eval() is a security risk' },
    { pattern: /\bexec\s*\(/,        reason: 'exec() is a security risk' },
    { pattern: /print\s*\(/,         reason: 'Use logging instead of print in production code' },
    { pattern: /SELECT\s+\*/i,       reason: 'SELECT * over-fetches — specify only required columns' },
  ],
  laravel: [
    { pattern: /DB::statement\s*\(\s*['"`].*\$/, reason: 'SQL injection risk — use query builder' },
    { pattern: /eval\s*\(/,          reason: 'eval() is a security risk' },
    { pattern: /SELECT\s+\*/i,       reason: 'SELECT * over-fetches — specify only required columns' },
  ],
  java: [
    { pattern: /System\.out\.print/, reason: 'Use a logger instead of System.out' },
    { pattern: /\.exec\s*\(/,        reason: 'Runtime.exec() is a security risk' },
    { pattern: /SELECT\s+\*/i,       reason: 'SELECT * over-fetches — specify only required columns' },
  ],
}

const N_PLUS_ONE_LOOP_PATTERN = /^\s*(for\s*[\s(]|for\s+\w+\s+(of|in)\s|\.forEach\s*\(|\.map\s*\(|while\s*\()/

const N_PLUS_ONE_QUERY_PATTERNS: Partial<Record<StackType, RegExp>> = {
  typescript: /await\s+\w*\.(findById|findOne|find|findAll|query|execute|raw|select)\s*\(/,
  python:     /\.(filter\s*\(|\.get\s*\(|execute\s*\(|fetchall\s*\(|fetchone\s*\()/,
  laravel:    /\b(find|findOrFail|where|first|get)\s*\(/,
  java:       /\.(find|findById|findAll|createQuery|executeQuery|getResultList)\s*\(/,
}

const LINTER_COMMANDS: Partial<Record<StackType, { cmd: string; args: string[] }>> = {
  typescript: { cmd: 'npx', args: ['eslint', '--format', 'json', 'src'] },
  react:      { cmd: 'npx', args: ['eslint', '--format', 'json', 'src'] },
  vue:        { cmd: 'npx', args: ['eslint', '--format', 'json', 'src'] },
  python:     { cmd: 'ruff', args: ['check', '--output-format', 'json', '.'] },
  laravel:    { cmd: 'vendor/bin/phpcs', args: ['--report=json', 'app'] },
  java:       { cmd: 'mvn', args: ['checkstyle:check', '-q'] },
}

export class CodeStandardsGate extends BaseGate {
  readonly name        = 'code-standards'
  readonly description = 'Lint errors, cyclomatic complexity, naming conventions, banned patterns'

  async check(_context: ContextEnvelope, config: AaidConfig): Promise<GateResult> {
    const evidence: GateEvidence[] = []

    evidence.push(await this.runLinter(config))
    evidence.push(await this.checkBannedPatterns(config))
    evidence.push(await this.checkNPlusOne(config))

    const failed = evidence.filter(e => !e.passed)
    if (failed.length === 0) return this.pass(evidence)

    return this.fail(
      `${failed.length} code standard check(s) failed`,
      evidence,
      failed.flatMap(e => e.remediation ?? [])
    )
  }

  private async runLinter(config: AaidConfig): Promise<GateEvidence> {
    const linterCmd = LINTER_COMMANDS[config.project.stack]
    if (!linterCmd) {
      return { check: 'lint', passed: true, severity: 'low', detail: `No linter configured for stack: ${config.project.stack}` }
    }

    try {
      execSync(`${linterCmd.cmd} ${linterCmd.args.join(' ')}`, {
        cwd:   process.cwd(),
        stdio: 'pipe',
      })
      return { check: 'lint', passed: true, severity: 'low', detail: 'Linter passed with zero errors' }
    } catch (err: unknown) {
      const output = (err as { stdout?: Buffer; stderr?: Buffer }).stdout?.toString() ?? ''
      const errorCount = this.parseLintErrorCount(output, config.project.stack)

      if (errorCount === null) {
        return {
          check:      'lint',
          passed:     false,
          severity:   'high',
          detail:     `${linterCmd.cmd} is not installed or failed to run`,
          remediation: [
            `Install ${linterCmd.cmd} to enable lint checking`,
            'Lint checking is required — install the linter before proceeding',
          ],
        }
      }

      const max = config.gates.code_standards.max_lint_errors
      return {
        check:      'lint',
        passed:     errorCount <= max,
        severity:   'high',
        detail:     `${errorCount} lint error(s) found (max allowed: ${max})`,
        remediation: errorCount > max
          ? [`Fix all ${errorCount} lint errors — run ${linterCmd.cmd} ${linterCmd.args.join(' ')} to see details`]
          : [],
      }
    }
  }

  private parseLintErrorCount(output: string, stack: StackType): number | null {
    try {
      if (['typescript', 'react', 'vue'].includes(stack)) {
        const results = JSON.parse(output) as Array<{ errorCount: number }>
        return results.reduce((sum, r) => sum + r.errorCount, 0)
      }
      if (stack === 'python') {
        const results = JSON.parse(output) as unknown[]
        return results.length
      }
      return 0
    } catch {
      return null
    }
  }

  private async checkBannedPatterns(config: AaidConfig): Promise<GateEvidence> {
    const patterns = BANNED_PATTERNS[config.project.stack] ?? []
    if (patterns.length === 0) {
      return { check: 'banned-patterns', passed: true, severity: 'low', detail: 'No banned patterns configured for this stack' }
    }

    const srcDir     = path.join(process.cwd(), 'src')
    const violations: string[] = []

    if (await fs.pathExists(srcDir)) {
      await this.scanDirectory(srcDir, patterns, violations)
    }

    if (violations.length > 0) {
      return {
        check:      'banned-patterns',
        passed:     false,
        severity:   'high',
        detail:     `${violations.length} banned pattern(s) found`,
        remediation: violations.slice(0, 5),
      }
    }

    return { check: 'banned-patterns', passed: true, severity: 'low', detail: 'No banned patterns found' }
  }

  private async scanDirectory(
    dir: string,
    patterns: Array<{ pattern: RegExp; reason: string }>,
    violations: string[]
  ): Promise<void> {
    const entries = await fs.readdir(dir, { withFileTypes: true })
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name)
      if (entry.isDirectory() && entry.name !== 'node_modules') {
        await this.scanDirectory(fullPath, patterns, violations)
      } else if (entry.isFile() && !entry.name.endsWith('.test.ts')) {
        const content = await fs.readFile(fullPath, 'utf8')
        for (const { pattern, reason } of patterns) {
          if (pattern.test(content)) {
            violations.push(`${path.relative(process.cwd(), fullPath)}: ${reason}`)
          }
        }
      }
    }
  }

  private async checkNPlusOne(config: AaidConfig): Promise<GateEvidence> {
    const queryPattern = N_PLUS_ONE_QUERY_PATTERNS[config.project.stack]
    if (!queryPattern) {
      return { check: 'n-plus-one', passed: true, severity: 'low', detail: 'No N+1 pattern check configured for this stack' }
    }

    const srcDir = path.join(process.cwd(), 'src')
    if (!(await fs.pathExists(srcDir))) {
      return { check: 'n-plus-one', passed: true, severity: 'low', detail: 'No src/ directory — skipping' }
    }

    const files = await this.collectSourceFiles(srcDir)
    const violations: string[] = []

    for (const file of files) {
      const content = await fs.readFile(file, 'utf8')
      const lines = content.split('\n')
      for (let i = 0; i < lines.length; i++) {
        if (N_PLUS_ONE_LOOP_PATTERN.test(lines[i])) {
          const window = lines.slice(i + 1, i + 15).join('\n')
          if (queryPattern.test(window)) {
            violations.push(`${path.relative(process.cwd(), file)}:${i + 1} — DB query inside loop (potential N+1)`)
          }
        }
      }
    }

    if (violations.length > 0) {
      return {
        check:      'n-plus-one',
        passed:     false,
        severity:   'high',
        detail:     `${violations.length} potential N+1 query pattern(s) detected`,
        remediation: [
          ...violations.slice(0, 5),
          'Use eager loading, JOIN queries, or batch fetching instead of querying inside loops',
          'TypeORM: use relations option — Sequelize: use include — Prisma: use include',
        ],
      }
    }

    return { check: 'n-plus-one', passed: true, severity: 'low', detail: 'No obvious N+1 query patterns detected' }
  }

  private async collectSourceFiles(dir: string): Promise<string[]> {
    const files: string[] = []
    const entries = await fs.readdir(dir, { withFileTypes: true })
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name)
      if (entry.isDirectory() && entry.name !== 'node_modules') {
        files.push(...await this.collectSourceFiles(fullPath))
      } else if (entry.isFile() && !entry.name.endsWith('.test.ts') && !entry.name.endsWith('.spec.ts')) {
        files.push(fullPath)
      }
    }
    return files
  }
}
