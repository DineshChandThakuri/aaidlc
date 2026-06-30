import { execSync } from 'child_process'
import fs from 'fs-extra'
import path from 'path'
import { BaseGate } from './base.gate.js'
import type { ContextEnvelope } from '../types/agent.types.js'
import type { AaidConfig, LanguageType, SeverityLevel } from '../types/config.types.js'
import type { GateResult, GateEvidence } from '../types/gate.types.js'

// Tier 1 — deterministic, always runs
const SECRET_PATTERNS: Array<{ name: string; pattern: RegExp }> = [
  { name: 'AWS Access Key',     pattern: /AKIA[0-9A-Z]{16}/ },
  { name: 'GitHub Token',       pattern: /ghp_[a-zA-Z0-9]{36}/ },
  { name: 'Private Key Header', pattern: /-----BEGIN (?:RSA |EC )?PRIVATE KEY-----/ },
  { name: 'Database URL',       pattern: /(?:postgres|mysql|mongodb):\/\/[^:]+:[^@]+@/ },
  { name: 'Generic API Key',    pattern: /api[_-]?key\s*[:=]\s*['"][a-zA-Z0-9]{20,}['"]/i },
  { name: 'Generic Secret',     pattern: /secret\s*[:=]\s*['"][^'"]{8,}['"]/i },
  { name: 'JWT Secret',         pattern: /jwt[_-]?secret\s*[:=]\s*['"][^'"]{8,}['"]/i },
  { name: 'Stripe Key',         pattern: /sk_(?:live|test)_[a-zA-Z0-9]{24,}/ },
]

const BANNED_SECURITY_PATTERNS: Array<{ name: string; pattern: RegExp; severity: SeverityLevel }> = [
  { name: 'eval() call',          pattern: /\beval\s*\(/,               severity: 'critical' },
  { name: 'SQL string concat',    pattern: /query\s*[+=]+\s*['"`][^'"]*\$\{/, severity: 'high'    },
  { name: 'innerHTML assignment', pattern: /\.innerHTML\s*=/,           severity: 'high'     },
  { name: 'document.write',       pattern: /document\.write\s*\(/,      severity: 'medium'   },
  { name: 'shell exec concat',    pattern: /exec\s*\(\s*['"`][^'"]*\$\{/, severity: 'critical' },
]

// Tier 2 — external audit tools per language
const AUDIT_COMMANDS: Partial<Record<LanguageType, { cmd: string; args: string[]; vulnExitCode?: number }>> = {
  typescript: { cmd: 'npm',       args: ['audit', '--json']                                },
  python:     { cmd: 'pip-audit', args: ['--format', 'json']                              },
  php:        { cmd: 'composer',  args: ['audit', '--format', 'json']                     },
  rust:       { cmd: 'cargo',     args: ['audit', '--json']                               },
  csharp:     { cmd: 'dotnet',    args: ['list', 'package', '--vulnerable'], vulnExitCode: 2 },
}

const INSTALL_INSTRUCTIONS: Partial<Record<LanguageType, string>> = {
  typescript: 'npm is bundled with Node.js 18+ — ensure it is in PATH',
  python:     'pip install pip-audit',
  php:        'Upgrade to Composer 2.4+ (includes audit command)',
  java:       'Add OWASP Dependency Check plugin to pom.xml or build.gradle',
  rust:       'cargo install cargo-audit',
  go:         'govulncheck: go install golang.org/x/vuln/cmd/govulncheck@latest',
  csharp:     'dotnet list package --vulnerable is built into .NET 5+ SDK — ensure the dotnet CLI is in PATH',
}

export class SecurityScanGate extends BaseGate {
  readonly name        = 'security-scan'
  readonly description = 'Secret detection, banned patterns, dependency audit (native tools), security agent coverage check'

  async check(context: ContextEnvelope, config: AaidConfig, staged = false, appPath?: string): Promise<GateResult> {
    const evidence: GateEvidence[] = []

    if (staged) {
      // Staged mode: scan only staged files for secrets and banned patterns.
      // Dependency audit and security headers are project-wide — skip them here.
      const files = await this.getStagedFiles(undefined, appPath)
      if (files.length === 0) {
        return this.pass([{ check: 'staged-files', passed: true, severity: 'low', detail: 'No staged files to scan' }])
      }
      evidence.push(await this.scanSecretsInFiles(files))
      evidence.push(await this.scanBannedPatternsInFiles(files))
    } else {
      evidence.push(await this.scanSecrets())
      evidence.push(await this.scanBannedPatterns())
      evidence.push(await this.checkSecurityHeaders(config))
      evidence.push(await this.runDependencyAudit(config))
      evidence.push(this.checkSecurityAgentCoverage(context))
    }

    const failOn  = config.gates.security_scan.fail_on
    const failing = evidence.filter(e => !e.passed && failOn.includes(e.severity))

    if (failing.length === 0) return this.pass(evidence)

    return this.fail(
      `${failing.length} security check(s) failed at ${failOn.join('/')} severity`,
      evidence,
      failing.flatMap(e => e.remediation ?? [])
    )
  }

  private async scanSecretsInFiles(files: string[]): Promise<GateEvidence> {
    const violations: string[] = []
    for (const file of files) {
      try {
        const content = await fs.readFile(file, 'utf8')
        for (const { name, pattern } of SECRET_PATTERNS) {
          if (pattern.test(content)) {
            violations.push(`${path.relative(process.cwd(), file)}: ${name}`)
          }
        }
      } catch { /* skip binary or unreadable files */ }
    }
    if (violations.length > 0) {
      return {
        check:      'secret-detection',
        passed:     false,
        severity:   'critical',
        detail:     `${violations.length} potential secret(s) found in staged files`,
        remediation: [
          ...violations.slice(0, 5),
          'Move secrets to environment variables or a secrets manager',
          'Add the file to .gitignore if it is a local config file',
        ],
      }
    }
    return { check: 'secret-detection', passed: true, severity: 'low', detail: 'No secrets detected in staged files' }
  }

  private async scanBannedPatternsInFiles(files: string[]): Promise<GateEvidence> {
    const critical: string[] = []
    const high: string[] = []
    for (const file of files) {
      try {
        const content = await fs.readFile(file, 'utf8')
        for (const { name, pattern, severity } of BANNED_SECURITY_PATTERNS) {
          if (pattern.test(content)) {
            const rel = path.relative(process.cwd(), file)
            if (severity === 'critical') critical.push(`${rel}: ${name}`)
            else                         high.push(`${rel}: ${name}`)
          }
        }
      } catch { /* skip binary or unreadable files */ }
    }
    const allViolations = [...critical, ...high]
    if (allViolations.length > 0) {
      return {
        check:      'banned-security-patterns',
        passed:     false,
        severity:   critical.length > 0 ? 'critical' : 'high',
        detail:     `${allViolations.length} banned security pattern(s) found in staged files`,
        remediation: allViolations.slice(0, 5),
      }
    }
    return { check: 'banned-security-patterns', passed: true, severity: 'low', detail: 'No banned security patterns in staged files' }
  }

  private async scanSecrets(): Promise<GateEvidence> {
    const srcDir    = path.join(process.cwd(), 'src')
    const violations: string[] = []

    if (await fs.pathExists(srcDir)) {
      await this.walkAndScan(srcDir, SECRET_PATTERNS.map(p => p.pattern), violations, SECRET_PATTERNS)
    }

    if (violations.length > 0) {
      return {
        check:      'secret-detection',
        passed:     false,
        severity:   'critical',
        detail:     `${violations.length} potential secret(s) found in source files`,
        remediation: [
          ...violations.slice(0, 5),
          'Move secrets to environment variables or a secrets manager',
          'Add the file to .gitignore if it is a local config file',
        ],
      }
    }
    return { check: 'secret-detection', passed: true, severity: 'low', detail: 'No secrets detected in source files' }
  }

  private async scanBannedPatterns(): Promise<GateEvidence> {
    const srcDir    = path.join(process.cwd(), 'src')
    const critical  = []
    const high      = []

    if (await fs.pathExists(srcDir)) {
      const entries = await this.allSourceFiles(srcDir)
      for (const file of entries) {
        const content = await fs.readFile(file, 'utf8')
        for (const { name, pattern, severity } of BANNED_SECURITY_PATTERNS) {
          if (pattern.test(content)) {
            const rel = path.relative(process.cwd(), file)
            if (severity === 'critical') critical.push(`${rel}: ${name}`)
            else                         high.push(`${rel}: ${name}`)
          }
        }
      }
    }

    const allViolations = [...critical, ...high]
    if (allViolations.length > 0) {
      return {
        check:      'banned-security-patterns',
        passed:     false,
        severity:   critical.length > 0 ? 'critical' : 'high',
        detail:     `${allViolations.length} banned security pattern(s) found`,
        remediation: allViolations.slice(0, 5),
      }
    }
    return { check: 'banned-security-patterns', passed: true, severity: 'low', detail: 'No banned security patterns found' }
  }

  private async runDependencyAudit(config: AaidConfig): Promise<GateEvidence> {
    if (config.project.language === 'java') return this.checkJavaDependencyConfig()

    const auditCmd = AUDIT_COMMANDS[config.project.language]
    if (!auditCmd) {
      return { check: 'dependency-audit', passed: true, severity: 'low', detail: `No audit tool configured for ${config.project.language}` }
    }

    try {
      execSync(`${auditCmd.cmd} ${auditCmd.args.join(' ')}`, { cwd: process.cwd(), stdio: 'pipe' })
      return { check: 'dependency-audit', passed: true, severity: 'low', detail: 'No dependency vulnerabilities found' }
    } catch (err: unknown) {
      const exitCode      = (err as { status?: number }).status ?? -1
      const stdout        = (err as { stdout?: Buffer }).stdout?.toString() ?? ''
      const vulnExitCode  = auditCmd.vulnExitCode ?? 1

      if (exitCode === vulnExitCode) {
        // This exit code means vulnerabilities were found (not a tool failure)
        const vulnCount = this.parseVulnCount(stdout, config.project.language)
        return {
          check:      'dependency-audit',
          passed:     false,
          severity:   'high',
          detail:     `${vulnCount ?? 'unknown number of'} vulnerability/vulnerabilities found by ${auditCmd.cmd}`,
          remediation: [
            `Run: ${auditCmd.cmd} ${auditCmd.args.join(' ')} for details`,
            'Fix or audit-resolve each vulnerability before proceeding',
          ],
        }
      }

      // Any other non-zero exit = tool not installed or failed
      return {
        check:      'dependency-audit',
        passed:     false,
        severity:   'high',
        detail:     `${auditCmd.cmd} is not installed or failed to run (exit ${exitCode})`,
        remediation: [
          `Install ${auditCmd.cmd}: ${INSTALL_INSTRUCTIONS[config.project.language] ?? 'see documentation'}`,
          'AI-based CVE detection is NOT a substitute — install the tool before proceeding',
        ],
      }
    }
  }

  private checkJavaDependencyConfig(): GateEvidence {
    const pomPath   = path.join(process.cwd(), 'pom.xml')
    const gradlePath = path.join(process.cwd(), 'build.gradle')
    const hasPom    = fs.existsSync(pomPath)
    const hasGradle = fs.existsSync(gradlePath)

    if (hasPom) {
      const pom = fs.readFileSync(pomPath, 'utf8')
      if (pom.includes('dependency-check')) {
        return { check: 'dependency-audit', passed: true, severity: 'low', detail: 'OWASP Dependency Check plugin found in pom.xml' }
      }
    }
    if (hasGradle) {
      const gradle = fs.readFileSync(gradlePath, 'utf8')
      if (gradle.includes('dependency-check')) {
        return { check: 'dependency-audit', passed: true, severity: 'low', detail: 'OWASP Dependency Check plugin found in build.gradle' }
      }
    }

    return {
      check:      'dependency-audit',
      passed:     false,
      severity:   'high',
      detail:     'OWASP Dependency Check plugin not found in build configuration',
      remediation: [
        'Add the OWASP Dependency Check plugin to pom.xml or build.gradle',
        'See: https://jeremylong.github.io/DependencyCheck/dependency-check-maven/',
      ],
    }
  }

  private checkSecurityAgentCoverage(context: ContextEnvelope): GateEvidence {
    const securityPhase = context.history.find(h => h.phase === 'security')
    if (!securityPhase) {
      return {
        check:      'security-agent-coverage',
        passed:     false,
        severity:   'medium',
        detail:     'Security agent has not run for this phase',
        remediation: ['Run: aaid run security — before running the security gate'],
      }
    }

    const content  = securityPhase.output.content.toLowerCase()
    const required = ['owasp', 'authentication', 'input validation', 'threat model']
    const missing  = required.filter(s => !content.includes(s))

    if (missing.length > 0) {
      return {
        check:      'security-agent-coverage',
        passed:     false,
        severity:   'medium',
        detail:     `Security report missing sections: ${missing.join(', ')}`,
        remediation: missing.map(s => `Re-run security agent — ensure '${s}' is addressed`),
      }
    }
    return { check: 'security-agent-coverage', passed: true, severity: 'low', detail: 'Security agent output covers all required sections' }
  }

  private parseVulnCount(output: string, language: LanguageType): number | null {
    try {
      if (language === 'typescript') {
        const json = JSON.parse(output) as { metadata?: { vulnerabilities?: { total?: number } } }
        return json?.metadata?.vulnerabilities?.total ?? null
      }
      if (language === 'csharp') {
        // dotnet list package --vulnerable: vulnerable packages are listed with a leading ">"
        const vulnLines = output.split('\n').filter(l => /^\s*>/.test(l))
        return vulnLines.length > 0 ? vulnLines.length : null
      }
      return null
    } catch { return null }
  }

  private async walkAndScan(
    dir: string,
    patterns: RegExp[],
    violations: string[],
    named: Array<{ name: string; pattern: RegExp }>
  ): Promise<void> {
    const entries = await fs.readdir(dir, { withFileTypes: true })
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name)
      if (entry.isDirectory() && !['node_modules', '.git', 'dist'].includes(entry.name)) {
        await this.walkAndScan(fullPath, patterns, violations, named)
      } else if (entry.isFile()) {
        const content = await fs.readFile(fullPath, 'utf8')
        for (const { name, pattern } of named) {
          if (pattern.test(content)) {
            violations.push(`${path.relative(process.cwd(), fullPath)}: ${name}`)
          }
        }
      }
    }
  }

  private async allSourceFiles(dir: string): Promise<string[]> {
    const files: string[] = []
    const entries = await fs.readdir(dir, { withFileTypes: true })
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name)
      if (entry.isDirectory() && !['node_modules', '.git', 'dist'].includes(entry.name)) {
        files.push(...await this.allSourceFiles(fullPath))
      } else if (entry.isFile()) {
        files.push(fullPath)
      }
    }
    return files
  }

  private async checkSecurityHeaders(config: AaidConfig): Promise<GateEvidence> {
    type HeaderIndicator = { patterns: RegExp[]; tool: string; installHint: string }
    const indicators: Partial<Record<LanguageType, HeaderIndicator>> = {
      typescript: {
        patterns: [
          /require\(['"]helmet['"]\)/,
          /from\s+['"]helmet['"]/,
          /app\.use\s*\(\s*helmet/,
          /setHeader\s*\(\s*['"]strict-transport-security/i,
          /setHeader\s*\(\s*['"]content-security-policy/i,
          /setHeader\s*\(\s*['"]x-frame-options/i,
        ],
        tool: 'helmet',
        installHint: 'npm install helmet  →  app.use(helmet())',
      },
      python: {
        patterns: [
          /flask_talisman/,
          /Talisman\s*\(/,
          /SECURE_HSTS_SECONDS/,
          /SECURE_SSL_REDIRECT/,
          /SecurityMiddleware/,
          /django\.middleware\.security/,
        ],
        tool: 'flask-talisman (Flask) or Django SecurityMiddleware',
        installHint: 'Flask: pip install flask-talisman  |  Django: add SecurityMiddleware + SECURE_HSTS_SECONDS in settings.py',
      },
      php: {
        patterns: [
          /SecureHeaders/,
          /Strict-Transport-Security/i,
          /X-Frame-Options/i,
          /->header\s*\(\s*['"]Strict-Transport/i,
        ],
        tool: 'Laravel SecureHeaders middleware',
        installHint: 'composer require bepsvpt/secure-headers  →  add SecureHeadersMiddleware to Kernel.php',
      },
      java: {
        patterns: [
          /\.headers\s*\(\)/,
          /httpStrictTransportSecurity/,
          /contentSecurityPolicy/,
          /frameOptions\s*\(\)/,
          /XContentTypeOptionsHeaderWriter/,
        ],
        tool: 'Spring Security headers config',
        installHint: 'Configure http.headers().frameOptions().deny().and().httpStrictTransportSecurity() in SecurityConfig',
      },
      go: {
        patterns: [
          /helmet\.Use\(/,
          /secure\./,
        ],
        tool: 'Go secure middleware',
        installHint: 'Use github.com/unrolled/secure or chi middleware',
      },
      csharp: {
        patterns: [
          /UseHsts\s*\(/,
          /UseHttpsRedirection\s*\(/,
          /AddHsts\s*\(/,
          /UseSecurityHeaders\s*\(/,
          /NWebsec/,
          /Strict-Transport-Security/i,
          /X-Frame-Options/i,
        ],
        tool: 'ASP.NET Core HSTS + security headers middleware',
        installHint: 'Add app.UseHsts() + app.UseHttpsRedirection() in Program.cs; consider dotnet add package NWebsec.AspNetCore.Middleware for full header control',
      },
    }

    const indicator = indicators[config.project.language]
    if (!indicator) {
      return { check: 'security-headers', passed: true, severity: 'low', detail: `No security header check configured for ${config.project.language}` }
    }

    const rootEntryFiles = ['app.ts', 'app.js', 'server.ts', 'server.js', 'index.ts', 'index.js',
      'main.ts', 'main.py', 'app.py', 'manage.py', 'bootstrap/app.php',
      'Program.cs', 'Startup.cs']
    const srcDir = path.join(process.cwd(), 'src')

    // Check root-level entry files first (fastest path)
    for (const filename of rootEntryFiles) {
      const filePath = path.join(process.cwd(), filename)
      if (await fs.pathExists(filePath)) {
        const content = await fs.readFile(filePath, 'utf8')
        if (indicator.patterns.some(p => p.test(content))) {
          return { check: 'security-headers', passed: true, severity: 'low', detail: `Security headers configured via ${indicator.tool} (found in ${filename})` }
        }
      }
    }

    // Fall back to full src/ scan
    if (await fs.pathExists(srcDir)) {
      const files = await this.allSourceFiles(srcDir)
      for (const file of files) {
        const content = await fs.readFile(file, 'utf8')
        if (indicator.patterns.some(p => p.test(content))) {
          return { check: 'security-headers', passed: true, severity: 'low', detail: `Security headers configured via ${indicator.tool} (found in ${path.relative(process.cwd(), file)})` }
        }
      }
    }

    return {
      check:      'security-headers',
      passed:     false,
      severity:   'high',
      detail:     `No security header middleware found — CTS standards require HSTS, X-Frame-Options, CSP, X-Content-Type-Options, and Referrer-Policy`,
      remediation: [
        `Install and configure ${indicator.tool}`,
        indicator.installHint,
        'Required headers: Strict-Transport-Security, X-Frame-Options, X-Content-Type-Options, Content-Security-Policy, Referrer-Policy',
      ],
    }
  }
}
