import fs from 'fs-extra'
import path from 'path'
import { BaseGate } from './base.gate.js'
import type { ContextEnvelope } from '../types/agent.types.js'
import type { AaidConfig, LanguageType } from '../types/config.types.js'
import type { GateResult, GateEvidence } from '../types/gate.types.js'

const TEST_EXTENSIONS: Partial<Record<LanguageType, { src: string[]; test: string[] }>> = {
  typescript: { src: ['.ts', '.tsx'], test: ['.test.ts', '.spec.ts', '.test.tsx', '.spec.tsx'] },
  python:     { src: ['.py'],         test: ['_test.py', 'test_.py'] },
  java:       { src: ['.java'],        test: ['Test.java'] },
  php:        { src: ['.php'],         test: ['Test.php'] },
  go:         { src: ['.go'],          test: ['_test.go'] },
  csharp:     { src: ['.cs'],          test: ['Tests.cs', 'Test.cs'] },
  ruby:       { src: ['.rb'],          test: ['_spec.rb'] },
  rust:       { src: ['.rs'],          test: [] },
}

const SKIP_PATTERNS: Partial<Record<LanguageType, RegExp[]>> = {
  typescript: [/it\.skip\s*\(/, /xit\s*\(/, /test\.skip\s*\(/],
  python:     [/@pytest\.mark\.skip/, /unittest\.skip/],
  java:       [/@Disabled/, /@Ignore/],
  php:        [/\$this->markTestSkipped/],
  go:         [/t\.Skip\s*\(/],
  csharp:     [/\[Ignore\]/, /\[Skip\]/],
  ruby:       [/\bskip\b/, /\bpending\b/],
}

export class TestCoverageGate extends BaseGate {
  readonly name        = 'test-coverage'
  readonly description = 'Test file presence, coverage threshold, no unjustified skips, no empty test files'

  async check(_context: ContextEnvelope, config: AaidConfig, _staged?: boolean, _appPath?: string): Promise<GateResult> {
    const evidence: GateEvidence[] = []

    evidence.push(await this.checkTestFilesExist(config))
    evidence.push(await this.checkCoverage(config))
    evidence.push(await this.checkNoUnjustifiedSkips(config))
    evidence.push(await this.checkNoEmptyTestFiles(config))

    const failed = evidence.filter(e => !e.passed)
    if (failed.length === 0) return this.pass(evidence)

    return this.fail(
      `${failed.length} test coverage check(s) failed`,
      evidence,
      failed.flatMap(e => e.remediation ?? [])
    )
  }

  private async checkTestFilesExist(config: AaidConfig): Promise<GateEvidence> {
    if (!config.gates.test_coverage.require_unit_tests) {
      return { check: 'test-files-exist', passed: true, severity: 'low', detail: 'Unit test requirement disabled' }
    }
    const srcDir = path.join(process.cwd(), 'src')
    if (!(await fs.pathExists(srcDir))) {
      return { check: 'test-files-exist', passed: true, severity: 'low', detail: 'No src/ directory — skipping' }
    }

    const exts = TEST_EXTENSIONS[config.project.language]
    if (!exts) {
      return { check: 'test-files-exist', passed: true, severity: 'low', detail: 'No test config for this language' }
    }

    const { src: srcExts, test: testSuffixes } = exts
    const srcFiles  = await this.findFiles(srcDir, srcExts, testSuffixes)
    const missing   = srcFiles.filter(f => !this.hasTestFile(f, testSuffixes, srcDir))

    if (missing.length > 0) {
      return {
        check:      'test-files-exist',
        passed:     false,
        severity:   'high',
        detail:     `${missing.length} source file(s) missing a test file`,
        remediation: missing.slice(0, 5).map(f => `Create test file for: ${path.relative(process.cwd(), f)}`),
      }
    }
    return { check: 'test-files-exist', passed: true, severity: 'low', detail: 'All source files have corresponding test files' }
  }

  private async checkCoverage(config: AaidConfig): Promise<GateEvidence> {
    const minimum = config.gates.test_coverage.minimum_coverage

    // Jest / vitest coverage report (all languages using JS tooling)
    const jestCoveragePath = path.join(process.cwd(), 'coverage', 'coverage-summary.json')
    if (await fs.pathExists(jestCoveragePath)) {
      const summary = await fs.readJson(jestCoveragePath) as { total?: { lines?: { pct?: number } } }
      const pct     = summary?.total?.lines?.pct ?? 0
      return {
        check:      'coverage-threshold',
        passed:     pct >= minimum,
        severity:   'high',
        detail:     `Line coverage: ${pct}% (minimum: ${minimum}%)`,
        remediation: pct < minimum ? [`Add tests to reach ${minimum}% line coverage (currently ${pct}%)`] : [],
      }
    }

    // .NET: coverlet Cobertura XML at TestResults/**/coverage.cobertura.xml
    if (config.project.language === 'csharp') {
      const coberturaPath = await this.findCoberturaReport()
      if (coberturaPath) {
        const xml = await fs.readFile(coberturaPath, 'utf8')
        const match = xml.match(/<coverage[^>]+line-rate="([0-9.]+)"/)
        if (match) {
          const pct = Math.round(parseFloat(match[1]) * 100)
          return {
            check:      'coverage-threshold',
            passed:     pct >= minimum,
            severity:   'high',
            detail:     `Line coverage: ${pct}% (minimum: ${minimum}%)`,
            remediation: pct < minimum ? [`Add tests to reach ${minimum}% line coverage (currently ${pct}%)`] : [],
          }
        }
      }
      return {
        check:      'coverage-threshold',
        passed:     false,
        severity:   'medium',
        detail:     'No coverage report found',
        remediation: [
          'Run: dotnet test --collect:"XPlat Code Coverage"',
          'Install coverlet: dotnet add package coverlet.collector',
          'Coverage report will be created in TestResults/**/coverage.cobertura.xml',
        ],
      }
    }

    return {
      check:      'coverage-threshold',
      passed:     false,
      severity:   'medium',
      detail:     `No coverage report found at coverage/coverage-summary.json`,
      remediation: [
        'Run tests with coverage: npx jest --coverage',
        'Ensure coverage reporter outputs coverage/coverage-summary.json',
      ],
    }
  }

  private async findCoberturaReport(): Promise<string | null> {
    const testResultsDir = path.join(process.cwd(), 'TestResults')
    if (!(await fs.pathExists(testResultsDir))) return null
    return this.walkForFile(testResultsDir, 'coverage.cobertura.xml')
  }

  private async walkForFile(dir: string, filename: string): Promise<string | null> {
    const entries = await fs.readdir(dir, { withFileTypes: true })
    for (const entry of entries) {
      const full = path.join(dir, entry.name)
      if (entry.isFile() && entry.name === filename) return full
      if (entry.isDirectory()) {
        const found = await this.walkForFile(full, filename)
        if (found) return found
      }
    }
    return null
  }

  private async checkNoUnjustifiedSkips(config: AaidConfig): Promise<GateEvidence> {
    const testDir = path.join(process.cwd(), 'src')
    if (!(await fs.pathExists(testDir))) {
      return { check: 'no-unjustified-skips', passed: true, severity: 'low', detail: 'No src/ directory' }
    }

    const exts = TEST_EXTENSIONS[config.project.language]
    if (!exts) {
      return { check: 'no-unjustified-skips', passed: true, severity: 'low', detail: 'No test config for this language' }
    }

    const skipPatterns = SKIP_PATTERNS[config.project.language]
    if (!skipPatterns) {
      return { check: 'no-unjustified-skips', passed: true, severity: 'low', detail: 'No skip patterns configured for this language' }
    }

    const { test: testSuffixes } = exts
    const testFiles = await this.findTestFiles(testDir, testSuffixes)
    const violations: string[] = []

    for (const file of testFiles) {
      const content = await fs.readFile(file, 'utf8')
      const lines   = content.split('\n')
      for (let i = 0; i < lines.length; i++) {
        for (const pattern of skipPatterns) {
          if (pattern.test(lines[i])) {
            const hasJustification = lines[i].includes('//') || (lines[i + 1] ?? '').includes('//')
            if (!hasJustification) {
              violations.push(`${path.relative(process.cwd(), file)}:${i + 1} — unskip or add // justification comment`)
            }
          }
        }
      }
    }

    if (violations.length > 0) {
      return {
        check:      'no-unjustified-skips',
        passed:     false,
        severity:   'medium',
        detail:     `${violations.length} unjustified skip(s) found`,
        remediation: violations.slice(0, 5),
      }
    }
    return { check: 'no-unjustified-skips', passed: true, severity: 'low', detail: 'No unjustified test skips' }
  }

  private async checkNoEmptyTestFiles(config: AaidConfig): Promise<GateEvidence> {
    const testDir = path.join(process.cwd(), 'src')
    if (!(await fs.pathExists(testDir))) {
      return { check: 'no-empty-test-files', passed: true, severity: 'low', detail: 'No src/ directory' }
    }

    const exts = TEST_EXTENSIONS[config.project.language]
    if (!exts) {
      return { check: 'no-empty-test-files', passed: true, severity: 'low', detail: 'No test config for this language' }
    }

    const { test: testSuffixes } = exts
    const testFiles = await this.findTestFiles(testDir, testSuffixes)
    const empty     = []

    for (const file of testFiles) {
      const content    = await fs.readFile(file, 'utf8')
      const assertions = (content.match(/\b(expect|assert|toBe|toEqual|should)\b/g) ?? []).length
      if (assertions === 0) empty.push(path.relative(process.cwd(), file))
    }

    if (empty.length > 0) {
      return {
        check:      'no-empty-test-files',
        passed:     false,
        severity:   'medium',
        detail:     `${empty.length} test file(s) with no assertions`,
        remediation: empty.slice(0, 5).map(f => `Add assertions to: ${f}`),
      }
    }
    return { check: 'no-empty-test-files', passed: true, severity: 'low', detail: 'All test files contain assertions' }
  }

  private async findFiles(dir: string, extensions: string[], testSuffixes: string[]): Promise<string[]> {
    const files: string[] = []
    const entries = await fs.readdir(dir, { withFileTypes: true })
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name)
      if (entry.isDirectory() && entry.name !== 'node_modules') {
        files.push(...await this.findFiles(fullPath, extensions, testSuffixes))
      } else if (entry.isFile()) {
        const isTestFile = testSuffixes.some(s => entry.name.endsWith(s))
        const isSrcFile  = extensions.some(e => entry.name.endsWith(e)) && !isTestFile
        if (isSrcFile) files.push(fullPath)
      }
    }
    return files
  }

  private async findTestFiles(dir: string, testSuffixes: string[]): Promise<string[]> {
    const files: string[] = []
    const entries = await fs.readdir(dir, { withFileTypes: true })
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name)
      if (entry.isDirectory() && entry.name !== 'node_modules') {
        files.push(...await this.findTestFiles(fullPath, testSuffixes))
      } else if (entry.isFile() && testSuffixes.some(s => entry.name.endsWith(s))) {
        files.push(fullPath)
      }
    }
    return files
  }

  private hasTestFile(srcFile: string, testSuffixes: string[], _srcDir: string): boolean {
    return testSuffixes.some(suffix => {
      const base     = srcFile.replace(/\.[^.]+$/, '')
      const testPath = base + suffix
      return fs.existsSync(testPath)
    })
  }
}
