import fs from 'fs-extra'
import path from 'path'
import type { AaidConfig, SeverityLevel } from '../types/config.types.js'
import type { StateCoordinator } from './state-coordinator.js'

// ---------------------------------------------------------------------------
// Blocking-review gate.
//
// The adversarial reviewer (`aaid review` / `/aaid-review`) writes a review.md
// beside each planning artifact with a frontmatter verdict + severity counts.
// This gate reads those verdicts and — only when gates.adversarial_review is
// blocking — halts phase progression if any artifact's review violates
// block_on. Advisory by default; bypassable via `aaid gate skip adversarial-review`.
// ---------------------------------------------------------------------------

const ARTIFACTS = ['architecture', 'backlog', 'prd'] as const
const BAD_VERDICTS = ['NOT_READY', 'CHANGES_REQUESTED']

export interface ReviewGateResult {
  blocked: boolean
  messages: string[]
}

interface ParsedReview {
  verdict?: string
  counts: Record<SeverityLevel, number>
}

function parseReview(md: string): ParsedReview {
  const counts: Record<SeverityLevel, number> = { critical: 0, high: 0, medium: 0, low: 0 }
  let verdict: string | undefined
  const fm = md.match(/^---\s*([\s\S]*?)\s*---/)
  const body = fm ? fm[1] : md
  const v = body.match(/verdict:\s*([A-Za-z_]+)/i)
  if (v) verdict = v[1].toUpperCase()
  for (const sev of ['critical', 'high', 'medium', 'low'] as SeverityLevel[]) {
    const m = body.match(new RegExp(`${sev}:\\s*(\\d+)`, 'i'))
    if (m) counts[sev] = parseInt(m[1], 10)
  }
  return { verdict, counts }
}

/**
 * Returns whether phase progression should be blocked by an artifact review.
 * No-op (never blocks) unless gates.adversarial_review is enabled AND blocking,
 * and no active `adversarial-review` bypass exists.
 */
export async function checkReviewGate(
  projectRoot: string,
  config: AaidConfig,
  coordinator: StateCoordinator
): Promise<ReviewGateResult> {
  const cfg = config.gates.adversarial_review
  if (!cfg?.enabled || !cfg.blocking) return { blocked: false, messages: [] }

  const bypassed = coordinator.getActiveBypasses().some(b => b.gate === 'adversarial-review')
  if (bypassed) return { blocked: false, messages: ['adversarial-review gate bypassed (active override)'] }

  const blockOn = cfg.block_on ?? ['critical']
  const messages: string[] = []

  for (const artifact of ARTIFACTS) {
    const reviewPath = path.join(projectRoot, 'aaid_artifacts', 'planning', artifact, 'review.md')
    if (!(await fs.pathExists(reviewPath))) continue
    const parsed = parseReview(await fs.readFile(reviewPath, 'utf8'))

    const failingSeverities = blockOn.filter(sev => (parsed.counts[sev] ?? 0) > 0)
    const badVerdict = parsed.verdict ? BAD_VERDICTS.includes(parsed.verdict) : false

    if (failingSeverities.length > 0 || badVerdict) {
      const bits: string[] = []
      if (parsed.verdict) bits.push(`verdict ${parsed.verdict}`)
      for (const sev of failingSeverities) bits.push(`${parsed.counts[sev]} ${sev}`)
      messages.push(`${artifact}: ${bits.join(', ')}`)
    }
  }

  return { blocked: messages.length > 0, messages }
}
