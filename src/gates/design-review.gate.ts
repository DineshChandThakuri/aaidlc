import fs from 'fs-extra'
import path from 'path'
import { BaseGate } from './base.gate.js'
import type { ContextEnvelope } from '../types/agent.types.js'
import type { AaidConfig } from '../types/config.types.js'
import type { GateResult, GateEvidence } from '../types/gate.types.js'

export class DesignReviewGate extends BaseGate {
  readonly name        = 'design-review'
  readonly description = 'Verifies ADR exists, patterns documented, no god objects, API contracts and data model present'

  async check(context: ContextEnvelope, config: AaidConfig, _staged?: boolean, _appPath?: string): Promise<GateResult> {
    const evidence: GateEvidence[] = []

    evidence.push(await this.checkAdrExists(config))
    evidence.push(this.checkPatternDocumented(context, config))
    evidence.push(this.checkNoGodObject(context))
    evidence.push(this.checkApiContracts(context))
    evidence.push(this.checkDataModel(context))
    evidence.push(await this.checkReadmeExists())
    evidence.push(await this.checkChangelogExists())

    const failed = evidence.filter(e => !e.passed)
    if (failed.length === 0) return this.pass(evidence)

    return this.fail(
      `${failed.length} design review check(s) failed`,
      evidence,
      failed.flatMap(e => e.remediation ?? [])
    )
  }

  private async checkAdrExists(config: AaidConfig): Promise<GateEvidence> {
    if (!config.gates.design_review.require_adr) {
      return { check: 'adr-exists', passed: true, severity: 'low', detail: 'ADR requirement disabled in config' }
    }
    const adrDirs = [
      path.join(process.cwd(), 'aaid_artifacts', 'planning', 'architecture', 'adrs'),
      path.join(process.cwd(), 'aaid_artifacts', 'planning', 'adrs'),
      path.join(process.cwd(), 'docs', 'adrs'),
      path.join(process.cwd(), '.aaid', 'adrs'),
    ]
    for (const dir of adrDirs) {
      if (await fs.pathExists(dir)) {
        const files = await fs.readdir(dir)
        const adrs  = files.filter(f => f.endsWith('.md') && !f.startsWith('.'))
        if (adrs.length > 0) {
          return { check: 'adr-exists', passed: true, severity: 'low', detail: `Found ${adrs.length} ADR(s) in ${dir}` }
        }
      }
    }
    return {
      check:      'adr-exists',
      passed:     false,
      severity:   'high',
      detail:     'No Architecture Decision Records found',
      remediation: [
        'Run: aaid run architect — to generate ADRs',
        'Or create an ADR manually in aaid_artifacts/planning/architecture/adrs/ADR-001-<title>.md',
      ],
    }
  }

  private checkPatternDocumented(context: ContextEnvelope, config: AaidConfig): GateEvidence {
    const archOutput = context.history.find(h => h.phase === 'architecture')
    if (!archOutput) {
      return {
        check:      'pattern-documented',
        passed:     false,
        severity:   'high',
        detail:     'Architecture phase has not run yet',
        remediation: ['Run: aaid run architect'],
      }
    }
    const content  = archOutput.output.content.toLowerCase()
    const patterns = config.project.patterns
    const missing  = patterns.filter(p => !content.includes(p.toLowerCase()))
    if (missing.length > 0) {
      return {
        check:      'pattern-documented',
        passed:     false,
        severity:   'high',
        detail:     `Design patterns not documented: ${missing.join(', ')}`,
        remediation: missing.map(p => `Ensure architect output explicitly describes the ${p} pattern application`),
      }
    }
    return { check: 'pattern-documented', passed: true, severity: 'low', detail: 'All configured patterns are documented' }
  }

  private checkNoGodObject(context: ContextEnvelope): GateEvidence {
    const archOutput = context.history.find(h => h.phase === 'architecture')
    if (!archOutput) {
      return { check: 'no-god-object', passed: true, severity: 'low', detail: 'Architecture phase not run — skipping' }
    }
    const content    = archOutput.output.content
    const components = (content.match(/\*\*\w[\w\s]+\*\*:/g) ?? [])
    const godObjects = components.filter(c => {
      const idx   = content.indexOf(c)
      const block = content.slice(idx, idx + 500)
      const responsibilities = (block.match(/- /g) ?? []).length
      return responsibilities > 5
    })
    if (godObjects.length > 0) {
      return {
        check:      'no-god-object',
        passed:     false,
        severity:   'medium',
        detail:     `Potential god object(s) detected with >5 responsibilities`,
        remediation: ['Break components with >5 responsibilities into focused sub-components'],
      }
    }
    return { check: 'no-god-object', passed: true, severity: 'low', detail: 'No god objects detected' }
  }

  private checkApiContracts(context: ContextEnvelope): GateEvidence {
    const archOutput = context.history.find(h => h.phase === 'architecture')
    if (!archOutput) {
      return { check: 'api-contracts', passed: true, severity: 'low', detail: 'Architecture phase not run — skipping' }
    }
    const content = archOutput.output.content.toLowerCase()
    const hasApi  = content.includes('api') && (content.includes('endpoint') || content.includes('openapi') || content.includes('contract'))
    if (!hasApi) {
      return {
        check:      'api-contracts',
        passed:     false,
        severity:   'medium',
        detail:     'No API contract definition found in architecture output',
        remediation: ['Ensure architect output includes an API contract section (endpoints, OpenAPI summary, or contract sketch)'],
      }
    }
    return { check: 'api-contracts', passed: true, severity: 'low', detail: 'API contracts present in architecture output' }
  }

  private checkDataModel(context: ContextEnvelope): GateEvidence {
    const archOutput = context.history.find(h => h.phase === 'architecture')
    if (!archOutput) {
      return { check: 'data-model', passed: true, severity: 'low', detail: 'Architecture phase not run — skipping' }
    }
    const content      = archOutput.output.content.toLowerCase()
    const hasDataModel = content.includes('data model') || content.includes('schema') || content.includes('entity') || content.includes('database')
    if (!hasDataModel) {
      return {
        check:      'data-model',
        passed:     false,
        severity:   'medium',
        detail:     'No data model found in architecture output',
        remediation: ['Ensure architect output includes a data model or schema overview'],
      }
    }
    return { check: 'data-model', passed: true, severity: 'low', detail: 'Data model present in architecture output' }
  }

  private async checkReadmeExists(): Promise<GateEvidence> {
    const readmePath = path.join(process.cwd(), 'README.md')
    if (!(await fs.pathExists(readmePath))) {
      return {
        check:      'readme-exists',
        passed:     false,
        severity:   'high',
        detail:     'README.md not found in project root',
        remediation: [
          'Create README.md with: project overview, prerequisites, environment variables, and local run instructions',
          'Reference .env.example for required environment variables',
        ],
      }
    }
    const content = await fs.readFile(readmePath, 'utf8')
    const nonEmptyLines = content.split('\n').filter(l => l.trim().length > 0).length
    if (nonEmptyLines < 10) {
      return {
        check:      'readme-exists',
        passed:     false,
        severity:   'medium',
        detail:     `README.md exists but is sparse (${nonEmptyLines} non-empty lines) — CTS standards require setup instructions, prerequisites, and environment variable documentation`,
        remediation: [
          'Add: prerequisites and system requirements',
          'Add: environment variables list with reference to .env.example',
          'Add: step-by-step local setup and run instructions',
        ],
      }
    }
    return { check: 'readme-exists', passed: true, severity: 'low', detail: `README.md present (${nonEmptyLines} non-empty lines)` }
  }

  private async checkChangelogExists(): Promise<GateEvidence> {
    const changelogPath = path.join(process.cwd(), 'CHANGELOG.md')
    if (!(await fs.pathExists(changelogPath))) {
      return {
        check:      'changelog-exists',
        passed:     false,
        severity:   'high',
        detail:     'CHANGELOG.md not found — CTS quality gate 9 requires it updated for all user-facing changes',
        remediation: [
          'Create CHANGELOG.md following Keep a Changelog format (https://keepachangelog.com)',
          'Add a dated entry for the current release with Added / Changed / Fixed sections',
        ],
      }
    }
    const content = await fs.readFile(changelogPath, 'utf8')
    const nonEmptyLines = content.split('\n').filter(l => l.trim().length > 0).length
    if (nonEmptyLines < 3) {
      return {
        check:      'changelog-exists',
        passed:     false,
        severity:   'medium',
        detail:     'CHANGELOG.md exists but has no entries',
        remediation: ['Add version entries with dated headers and change descriptions (Added / Changed / Fixed / Removed)'],
      }
    }
    return { check: 'changelog-exists', passed: true, severity: 'low', detail: `CHANGELOG.md present with entries` }
  }
}
