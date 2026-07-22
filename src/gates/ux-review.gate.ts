import fs from 'fs-extra'
import path from 'path'
import { BaseGate } from './base.gate.js'
import type { ContextEnvelope } from '../types/agent.types.js'
import type { AaidConfig } from '../types/config.types.js'
import type { GateResult, GateEvidence } from '../types/gate.types.js'

/**
 * Quality gate for the `design` phase. Verifies the UX/UI design spec the
 * designer agent produces actually contains the things downstream phases
 * depend on — accessibility, a design system, explicit UI states, and
 * wireframes — rather than a vague description. Reads the design output from
 * phase history when available, else the on-disk design.md.
 */
export class UxReviewGate extends BaseGate {
  readonly name        = 'ux-review'
  readonly description = 'Verifies the design spec documents accessibility (WCAG), a design system, UI states, wireframes, and responsive behavior'

  async check(context: ContextEnvelope, config: AaidConfig, _staged?: boolean, _appPath?: string): Promise<GateResult> {
    const content = await this.loadDesignContent(context)

    if (content === null) {
      return this.fail(
        'No design spec found',
        [{
          check:      'design-artifact-exists',
          passed:     false,
          severity:   'high',
          detail:     'The design phase has not produced a spec (no design output in history and no aaid_artifacts/planning/design/design.md)',
          remediation: [
            'Run: aaid run designer — to generate the UX/UI design spec',
            'Or in chat: /aaid-design',
          ],
        }],
        ['Run: aaid run designer']
      )
    }

    const lower = content.toLowerCase()
    const evidence: GateEvidence[] = [
      this.checkAccessibility(lower, config),
      this.checkDesignSystem(lower),
      this.checkStates(lower),
      this.checkWireframes(lower),
      this.checkResponsive(lower),
    ]

    const failed = evidence.filter(e => !e.passed)
    if (failed.length === 0) return this.pass(evidence)

    return this.fail(
      `${failed.length} UX review check(s) failed`,
      evidence,
      failed.flatMap(e => e.remediation ?? [])
    )
  }

  private async loadDesignContent(context: ContextEnvelope): Promise<string | null> {
    const fromHistory = context.history.find(h => h.phase === 'design')?.output.content
    if (fromHistory && fromHistory.trim().length > 0) return fromHistory

    const docPath = path.join(process.cwd(), 'aaid_artifacts', 'planning', 'design', 'design.md')
    if (await fs.pathExists(docPath)) return fs.readFile(docPath, 'utf8')

    return null
  }

  private checkAccessibility(content: string, config: AaidConfig): GateEvidence {
    if (config.gates.ux_review?.require_accessibility === false) {
      return { check: 'accessibility-documented', passed: true, severity: 'low', detail: 'Accessibility requirement disabled in config' }
    }
    const hasA11y =
      (content.includes('accessibility') || content.includes('wcag') || content.includes('a11y')) &&
      (content.includes('contrast') || content.includes('keyboard') || content.includes('aria') || content.includes('focus'))
    if (!hasA11y) {
      return {
        check:      'accessibility-documented',
        passed:     false,
        severity:   'high',
        detail:     'Design spec does not document a concrete accessibility section (expected WCAG contrast, keyboard, focus, or ARIA guidance)',
        remediation: ['Add an Accessibility (WCAG 2.1 AA) section covering contrast, keyboard operability, focus order, and ARIA semantics'],
      }
    }
    return { check: 'accessibility-documented', passed: true, severity: 'low', detail: 'Accessibility (WCAG) guidance present' }
  }

  private checkDesignSystem(content: string): GateEvidence {
    const hasTokens     = content.includes('token') || content.includes('design system') || content.includes('type scale') || content.includes('spacing')
    const hasComponents = content.includes('component')
    if (!hasTokens || !hasComponents) {
      return {
        check:      'design-system-defined',
        passed:     false,
        severity:   'medium',
        detail:     'Design spec lacks a design-system foundation (design tokens and/or a component inventory)',
        remediation: ['Add design tokens (color roles, type scale, spacing) and a reusable component inventory with variants and states'],
      }
    }
    return { check: 'design-system-defined', passed: true, severity: 'low', detail: 'Design tokens and component inventory present' }
  }

  private checkStates(content: string): GateEvidence {
    const stateWords = ['empty', 'loading', 'error', 'disabled', 'success']
    const hits = stateWords.filter(w => content.includes(w)).length
    if (hits < 2) {
      return {
        check:      'ui-states-defined',
        passed:     false,
        severity:   'medium',
        detail:     'Design spec does not define UI states (empty / loading / error / success / disabled)',
        remediation: ['For each key screen or component, specify its empty, loading, error, success, and disabled states'],
      }
    }
    return { check: 'ui-states-defined', passed: true, severity: 'low', detail: 'UI states documented' }
  }

  private checkWireframes(content: string): GateEvidence {
    const hasScreens = content.includes('wireframe') || content.includes('screen') || content.includes('layout')
    if (!hasScreens) {
      return {
        check:      'wireframes-present',
        passed:     false,
        severity:   'medium',
        detail:     'Design spec has no screen/wireframe definitions',
        remediation: ['Add key screens with low-fidelity wireframes, layout regions, and the components each uses'],
      }
    }
    return { check: 'wireframes-present', passed: true, severity: 'low', detail: 'Screens / wireframes present' }
  }

  private checkResponsive(content: string): GateEvidence {
    const hasResponsive = content.includes('responsive') || content.includes('breakpoint') || content.includes('mobile') || content.includes('viewport')
    if (!hasResponsive) {
      return {
        check:      'responsive-documented',
        passed:     false,
        severity:   'low',
        detail:     'Design spec does not describe responsive / breakpoint behavior',
        remediation: ['Add a responsive section: breakpoints and how each key screen reflows across mobile / tablet / desktop'],
      }
    }
    return { check: 'responsive-documented', passed: true, severity: 'low', detail: 'Responsive behavior documented' }
  }
}
