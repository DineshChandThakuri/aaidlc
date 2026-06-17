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
}
