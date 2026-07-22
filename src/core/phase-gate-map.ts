import type { SDLCPhase } from '../types/agent.types.js'
import type { GateName, AaidConfig } from '../types/config.types.js'

export interface GateRef {
  gate: GateName
  blocking: boolean
}

export interface PhaseGateEntry {
  phase: SDLCPhase
  gates: GateRef[]
}

export const DEFAULT_PHASE_GATE_MAP: PhaseGateEntry[] = [
  { phase: 'requirements',        gates: [] },
  { phase: 'competitor-analysis', gates: [] },
  { phase: 'gtm',                 gates: [] },
  { phase: 'design', gates: [
    { gate: 'ux-review', blocking: true },
  ]},
  { phase: 'architecture', gates: [
    { gate: 'design-review', blocking: true },
  ]},
  { phase: 'development', gates: [
    { gate: 'design-review',  blocking: true },
    { gate: 'code-standards', blocking: true },
  ]},
  { phase: 'testing', gates: [
    { gate: 'test-coverage', blocking: true },
  ]},
  { phase: 'security', gates: [
    { gate: 'security-scan', blocking: true },
  ]},
  { phase: 'review', gates: [
    { gate: 'code-standards', blocking: true  },
    { gate: 'security-scan',  blocking: false },
  ]},
  { phase: 'documentation', gates: [] },
  { phase: 'deployment',    gates: [] },
]

export function gatesForPhase(phase: SDLCPhase, config: AaidConfig): GateRef[] {
  const userOverride = config.gate_phases?.[phase]
  const base = userOverride
    ?? DEFAULT_PHASE_GATE_MAP.find(e => e.phase === phase)?.gates
    ?? []

  return base.filter(ref => {
    const gateConfig = config.gates[ref.gate as keyof typeof config.gates]
    return typeof gateConfig === 'object' && 'enabled' in gateConfig
      ? (gateConfig as { enabled: boolean }).enabled !== false
      : true
  })
}

export function nextPhase(current: SDLCPhase, config: AaidConfig): SDLCPhase | null {
  const sequence: SDLCPhase[] = [
    'requirements',
    ...(config.discovery?.competitor_analysis ? ['competitor-analysis' as SDLCPhase] : []),
    ...(config.discovery?.gtm_strategy        ? ['gtm' as SDLCPhase]                : []),
    'design',
    'architecture',
    'development',
    'testing',
    'security',
    'review',
    'documentation',
    'deployment',
  ]
  const idx = sequence.indexOf(current)
  return idx === -1 || idx === sequence.length - 1 ? null : sequence[idx + 1]
}
