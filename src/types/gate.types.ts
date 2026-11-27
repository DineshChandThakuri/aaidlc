import type { SeverityLevel } from './config.types.js'

export interface GateEvidence {
  check: string
  passed: boolean
  severity: SeverityLevel
  detail: string
  remediation?: string[]
}

export interface GateResult {
  gate: string
  passed: boolean
  blocking: boolean
  timestamp: string
  evidence: GateEvidence[]
  reason?: string
  remediations?: string[]
  /**
   * What the run actually covered. A `staged` run inspected only the files about
   * to be committed, so it is the right evidence for *that commit* but says
   * nothing about the rest of the repository — recording it without this marker
   * would let a partial scan be read later as a full-repo pass.
   *
   * Absent on results written before 2.1.0; treat as `full` only where the
   * distinction does not matter.
   */
  scope?: 'full' | 'staged'
}
