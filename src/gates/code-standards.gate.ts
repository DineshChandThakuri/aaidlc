import { execSync } from 'child_process'
import fs from 'fs-extra'
import path from 'path'
import { BaseGate } from './base.gate.js'
import type { ContextEnvelope } from '../types/agent.types.js'
import type { AaidConfig, LanguageType } from '../types/config.types.js'
import type { GateResult, GateEvidence } from '../types/gate.types.js'

const BANNED_PATTERNS: Record<string, Array<{ pattern: RegExp; reason: string }>> = {
  typescript: [
    { pattern: /:\s*any\b/,          reason: 'Use unknown or a specific type instead of any' },
    { pattern: /\/\/ @ts-ignore/,    reason: 'Fix the type error instead of suppressing it' },
    { pattern: /\beval\s*\(/,        reason: 'eval() is a security risk' },
    { pattern: /SELECT\s+\*/i,       reason: 'SELECT * over-fetches — specify only required columns' },
  ],
  python: [
    { pattern: /\beval\s*\(/,        reason: 'eval() is a security risk' },
    { pattern: /\bexec\s*\(/,        reason: 'exec() is a security risk' },
    { pattern: /print\s*\(/,         reason: 'Use logging instead of print in production code' },
    { pattern: /SELECT\s+\*/i,       reason: 'SELECT * over-fetches — specify only required columns' },
  ],
  php: [
    { pattern: /DB::statement\s*\(\s*['"`].*\$/, reason: 'SQL injection risk — use query builder' },
    { pattern: /eval\s*\(/,          reason: 'eval() is a security risk' },
    { pattern: /SELECT\s+\*/i,       reason: 'SELECT * over-fetches — specify only required columns' },
  ],
  java: [
    { pattern: /System\.out\.print/, reason: 'Use a logger instead of System.out' },
    { pattern: /\.exec\s*\(/,        reason: 'Runtime.exec() is a security risk' },
    { pattern: /SELECT\s+\*/i,       reason: 'SELECT * over-fetches — specify only required columns' },
  ],
  go: [
    { pattern: /\bpanic\s*\(/,       reason: 'Avoid panic() in production code — return errors instead' },
    { pattern: /fmt\.Print(?!f)/,    reason: 'Use structured logging instead of fmt.Print' },
  ],
  csharp: [
    { pattern: /\.Result\b/,         reason: 'Avoid .Result on Tasks — use await instead (risk of deadlock)' },
    { pattern: /\bConsole\.Write/,   reason: 'Use ILogger instead of Console.Write in production code' },
  ],
  ruby: [
    { pattern: /\beval\s*\(/,        reason: 'eval() is a security risk' },
    { pattern: /send\s*\(/,          reason: 'Dynamic send() can bypass method visibility — use explicit calls' },
  ],
  rust: [
    { pattern: /\.unwrap\(\)/,       reason: 'Avoid .unwrap() in production — handle errors with ? or match' },
    { pattern: /\.expect\(/,         reason: 'Prefer returning Result<> over .expect() in library code' },
  ],
}

const N_PLUS_ONE_LOOP_PATTERN = /^\s*(for\s*[\s(]|for\s+\w+\s+(of|in)\s|\.forEach\s*\(|\.map\s*\(|while\s*\()/

const N_PLUS_ONE_QUERY_PATTERNS: Partial<Record<LanguageType, RegExp>> = {
  typescript: /await\s+\w*\.(findById|findOne|find|findAll|query|execute|raw|select)\s*\(/,
  python:     /\.(filter\s*\(|\.get\s*\(|execute\s*\(|fetchall\s*\(|fetchone\s*\()/,
  php:        /\b(find|findOrFail|where|first|get)\s*\(/,
  java:       /\.(find|findById|findAll|createQuery|executeQuery|getResultList)\s*\(/,
}

const LINTER_COMMANDS: Partial<Record<LanguageType, { cmd: string; args: string[]; dirArg: string }>> = {
  typescript: { cmd: 'npx', args: ['eslint', '--format', 'json'], dirArg: 'src' },
  python:     { cmd: 'ruff', args: ['check', '--output-format', 'json'], dirArg: '.' },
  java:       { cmd: 'mvn', args: ['checkstyle:check', '-q'], dirArg: '' },
  php:        { cmd: 'vendor/bin/phpcs', args: ['--report=json'], dirArg: 'app' },
  go:         { cmd: 'golangci-lint', args: ['run', '--out-format', 'json'], dirArg: './...' },
  ruby:       { cmd: 'rubocop', args: ['--format', 'json'], dirArg: '.' },
  rust:       { cmd: 'cargo', args: ['clippy', '--message-format', 'json'], dirArg: '' },
}

const STACK_EXTENSIONS: Partial<Record<LanguageType, string[]>> = {
  typescript: ['.ts', '.tsx'],
  python:     ['.py'],
  java:       ['.java'],
  php:        ['.php'],
  go:         ['.go'],
  csharp:     ['.cs'],
  ruby:       ['.rb'],
  rust:       ['.rs'],
}

export class CodeStandardsGate extends BaseGate {
  readonly name        = 'code-standards'
  readonly description = 'Lint errors, cyclomatic complexity, naming conventions, banned patterns'

  async check(_context: ContextEnvelope, config: AaidConfig, staged = false): Promise<GateResult> {
    const evidence: GateEvidence[] = []

    if (staged) {
      const extensions = STACK_EXTENSIONS[config.project.language] ?? []
      const files = await this.getStagedFiles(extensions)
      if (files.length === 0) {
        return this.pass([{ check: 'staged-files', passed: true, severity: 'low', detail: 'No staged source files to check' }])
      }
      evidence.push(await this.runLinterOnFiles(config, files))
      evidence.push(await this.checkBannedPatternsOnFiles(config, files))
      evidence.push(await this.checkNPlusOneOnFiles(config, files))
    } else {
      evidence.push(await this.runLinter(config))
      evidence.push(await this.checkBannedPatterns(config))
      evidence.push(await this.checkNPlusOne(config))
    }

    const failed = evidence.filter(e => !e.passed)
    if (failed.length === 0) return this.pass(evidence)

    return this.fail(
      `${failed.length} code standard check(s) failed`,
      evidence,
      failed.flatMap(e => e.remediation ?? [])
    )
  }

  private async runLinter(config: AaidConfig): Promise<GateEvidence> {
    const linterCmd = LINTER_COMMANDS[config.project.language]
    if (!linterCmd) {
      return { check: 'lint', passed: true, severity: 'low', detail: `No linter configured for stack: ${config.project.language}` }
    }

    try {
      execSync(`${linterCmd.cmd} ${linterCmd.args.join(' ')} ${linterCmd.dirArg}`, {
        cwd:   process.cwd(),
        stdio: 'pipe',
      })
      return { check: 'lint', passed: true, severity: 'low', detail: 'Linter passed with zero errors' }
    } catch (err: unknown) {
      const output = (err as { stdout?: Buffer; stderr?: Buffer }).stdout?.toString() ?? ''
      const errorCount = this.parseLintErrorCount(output, config.project.language)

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
          ? [`Fix all ${errorCount} lint errors — run ${linterCmd.cmd} ${linterCmd.args.join(' ')} ${linterCmd.dirArg} to see details`]
          : [],
      }
    }
  }

  private async runLinterOnFiles(config: AaidConfig, files: string[]): Promise<GateEvidence> {
    const linterCmd = LINTER_COMMANDS[config.project.language]
    if (!linterCmd || config.project.language === 'java') {
      return { check: 'lint', passed: true, severity: 'low', detail: 'Staged lint not supported for this stack — run full gate for lint check' }
    }

    const quotedFiles = files.map(f => `"${f}"`).join(' ')
    const cmd = `${linterCmd.cmd} ${linterCmd.args.join(' ')} ${quotedFiles}`

    try {
      execSync(cmd, { cwd: process.cwd(), stdio: 'pipe' })
      return { check: 'lint', passed: true, severity: 'low', detail: `Linter passed on ${files.length} staged file(s)` }
    } catch (err: unknown) {
      const output = (err as { stdout?: Buffer }).stdout?.toString() ?? ''
      const errorCount = this.parseLintErrorCount(output, config.project.language)
      if (errorCount === null) {
        return {
          check:      'lint',
          passed:     false,
          severity:   'high',
          detail:     `${linterCmd.cmd} is not installed or failed to run`,
          remediation: [`Install ${linterCmd.cmd} to enable lint checking`],
        }
      }
      const max = config.gates.code_standards.max_lint_errors
      return {
        check:      'lint',
        passed:     errorCount <= max,
        severity:   'high',
        detail:     `${errorCount} lint error(s) in staged files (max: ${max})`,
        remediation: errorCount > max
          ? [`Fix ${errorCount} lint error(s) in: ${files.map(f => path.relative(process.cwd(), f)).join(', ')}`]
          : [],
      }
    }
  }

  private parseLintErrorCount(output: string, language: LanguageType): number | null {
    try {
      if (language === 'typescript') {
        const results = JSON.parse(output) as Array<{ errorCount: number }>
        return results.reduce((sum, r) => sum + r.errorCount, 0)
      }
      if (language === 'python') {
        const results = JSON.parse(output) as unknown[]
        return results.length
      }
      return 0
    } catch {
      return null
    }
  }

  private async checkBannedPatternsOnFiles(config: AaidConfig, files: string[]): Promise<GateEvidence> {
    const patterns = BANNED_PATTERNS[config.project.language] ?? []
    if (patterns.length === 0) {
      return { check: 'banned-patterns', passed: true, severity: 'low', detail: 'No banned patterns configured for this stack' }
    }
    const violations: string[] = []
    for (const file of files) {
      if (file.endsWith('.test.ts') || file.endsWith('.spec.ts')) continue
      const content = await fs.readFile(file, 'utf8')
      for (const { pattern, reason } of patterns) {
        if (pattern.test(content)) {
          violations.push(`${path.relative(process.cwd(), file)}: ${reason}`)
        }
      }
    }
    if (violations.length > 0) {
      return {
        check:      'banned-patterns',
        passed:     false,
        severity:   'high',
        detail:     `${violations.length} banned pattern(s) found in staged files`,
        remediation: violations.slice(0, 5),
      }
    }
    return { check: 'banned-patterns', passed: true, severity: 'low', detail: 'No banned patterns found in staged files' }
  }

  private async checkNPlusOneOnFiles(config: AaidConfig, files: string[]): Promise<GateEvidence> {
    const queryPattern = N_PLUS_ONE_QUERY_PATTERNS[config.project.language]
    if (!queryPattern) {
      return { check: 'n-plus-one', passed: true, severity: 'low', detail: 'No N+1 pattern check configured for this stack' }
    }
    const violations: string[] = []
    for (const file of files) {
      if (file.endsWith('.test.ts') || file.endsWith('.spec.ts')) continue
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
        detail:     `${violations.length} potential N+1 query pattern(s) in staged files`,
        remediation: [
          ...violations.slice(0, 5),
          'Use eager loading, JOIN queries, or batch fetching instead of querying inside loops',
        ],
      }
    }
    return { check: 'n-plus-one', passed: true, severity: 'low', detail: 'No N+1 query patterns in staged files' }
  }

  private async checkBannedPatterns(config: AaidConfig): Promise<GateEvidence> {
    const patterns = BANNED_PATTERNS[config.project.language] ?? []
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
    const queryPattern = N_PLUS_ONE_QUERY_PATTERNS[config.project.language]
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
