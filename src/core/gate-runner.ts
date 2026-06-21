import type { BaseGate } from '../gates/base.gate.js'
import type { ContextEnvelope, GateBypass } from '../types/agent.types.js'
import type { AaidConfig } from '../types/config.types.js'
import type { GateResult } from '../types/gate.types.js'
import type { GateRef } from './phase-gate-map.js'
import { logger } from './logger.js'

export class GateFailureError extends Error {
  readonly name = 'GateFailureError'
  constructor(public readonly result: GateResult) {
    super(`Gate failed: ${result.gate} — ${result.reason ?? 'see evidence'}`)
  }
}

export class GateRunner {
  private gates: Map<string, BaseGate> = new Map()
  private bypasses: GateBypass[] = []

  register(gate: BaseGate): void {
    this.gates.set(gate.name, gate)
  }

  setBypasses(bypasses: GateBypass[]): void {
    this.bypasses = bypasses
  }

  private getActiveBypass(gateName: string): GateBypass | undefined {
    const now = new Date()
    return this.bypasses.find(b =>
      b.gate === gateName &&
      (!b.expiresAt || new Date(b.expiresAt) > now)
    )
  }

  async run(
    gateName: string,
    envelope:  ContextEnvelope,
    config:    AaidConfig,
    staged   = false,
    appPath?: string,
  ): Promise<GateResult> {
    const bypass = this.getActiveBypass(gateName)
    if (bypass) {
      logger.warn(`Gate "${gateName}" bypassed — Reason: ${bypass.reason}`)
      if (bypass.expiresAt) logger.warn(`  Bypass expires: ${bypass.expiresAt}`)
      return {
        gate:      gateName,
        passed:    true,
        blocking:  false,
        timestamp: new Date().toISOString(),
        reason:    `BYPASSED: ${bypass.reason}`,
        evidence:  [],
      }
    }

    const gate = this.gates.get(gateName)
    if (!gate) throw new Error(`Gate not registered: '${gateName}'`)
    const result = await gate.check(envelope, config, staged, appPath)
    logger.gate(result)
    return result
  }

  /**
   * Run gates in sequence. Stops on the first blocking failure.
   * Pass `only` to re-run only specific gates (used on retry — skips gates that already passed).
   */
  async runSequential(
    gates:    GateRef[],
    envelope: ContextEnvelope,
    config:   AaidConfig,
    only?:    string[]
  ): Promise<GateResult[]> {
    const toRun  = only ? gates.filter(g => only.includes(g.gate)) : gates
    const results: GateResult[] = []

    for (const ref of toRun) {
      const bypass = this.getActiveBypass(ref.gate)
      if (bypass) {
        logger.warn(`Gate "${ref.gate}" bypassed — Reason: ${bypass.reason}`)
        results.push({
          gate:      ref.gate,
          passed:    true,
          blocking:  false,
          timestamp: new Date().toISOString(),
          reason:    `BYPASSED: ${bypass.reason}`,
          evidence:  [],
        })
        continue
      }

      const gate = this.gates.get(ref.gate)
      if (!gate) throw new Error(`Gate not registered: '${ref.gate}'`)

      const result    = await gate.check(envelope, config)
      result.blocking = ref.blocking
      logger.gate(result)
      results.push(result)

      if (!result.passed && ref.blocking) {
        // Stop immediately on first blocking failure
        return results
      }
    }

    return results
  }

  async runAll(envelope: ContextEnvelope, config: AaidConfig): Promise<GateResult[]> {
    const allRefs: GateRef[] = [...this.gates.keys()].map(name => ({ gate: name as never, blocking: true }))
    return this.runSequential(allRefs, envelope, config)
  }
}
