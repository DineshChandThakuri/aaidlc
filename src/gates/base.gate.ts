import type { ContextEnvelope } from '../types/agent.types.js'
import type { AaidConfig } from '../types/config.types.js'
import type { GateResult, GateEvidence } from '../types/gate.types.js'

export abstract class BaseGate {
  abstract readonly name: string
  abstract readonly description: string

  abstract check(context: ContextEnvelope, config: AaidConfig): Promise<GateResult>

  protected pass(evidence: GateEvidence[]): GateResult {
    return {
      gate:      this.name,
      passed:    true,
      blocking:  true,
      timestamp: new Date().toISOString(),
      evidence,
    }
  }

  protected fail(reason: string, evidence: GateEvidence[], remediations: string[]): GateResult {
    return {
      gate:        this.name,
      passed:      false,
      blocking:    true,
      timestamp:   new Date().toISOString(),
      evidence,
      reason,
      remediations,
    }
  }
}
