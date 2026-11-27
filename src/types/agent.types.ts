import type { AgentName } from './config.types.js'
import type { GateResult } from './gate.types.js'

export type SDLCPhase =
  | 'requirements'
  | 'competitor-analysis'
  | 'gtm'
  | 'design'
  | 'architecture'
  | 'development'
  | 'testing'
  | 'security'
  | 'review'
  | 'documentation'
  | 'deployment'

export interface StandardsContext {
  stack: string
  rules: Record<string, unknown>
  banned: Array<{ pattern: string; reason: string }>
}

export interface ProjectContext {
  name: string
  stack: string
  patterns: string[]
  standards: StandardsContext
}

export interface AgentOutput {
  agent: AgentName
  content: string
  sections: Record<string, string>
  metadata?: Record<string, unknown>
}

export interface AgentInput {
  instruction: string
  task?: string
  storyId?: string
  options?: Record<string, unknown>
}

export interface PhaseResult {
  phase: SDLCPhase
  agent: AgentName
  completedAt: string
  output: AgentOutput
  gateResults: GateResult[]
  /**
   * Repo-relative paths this agent run wrote. Enables commit attribution to tell
   * an agent run that produced the staged files from an unrelated one that merely
   * happened in the same time window. Optional: entries written before 1.13.0
   * have no file list and fall back to time-window matching alone.
   */
  filesTouched?: string[]
  /** Story this run belongs to, when it was story-scoped. */
  storyId?: string
}

export interface GateHistory {
  lastRun: Record<string, string>
  results: Record<string, GateResult>
}

export interface RetryState {
  phase: SDLCPhase
  attempt: number
  failedGates: string[]
  lastRemediationAt: string
}

export interface SdlcState {
  phase: SDLCPhase | null
  history: PhaseResult[]
  gates: GateHistory
  retryState?: RetryState
}

export interface GateBypass {
  gate: string
  reason: string
  bypassedAt: string
  expiresAt?: string
}

export interface ContextEnvelope {
  project: ProjectContext
  phase: SDLCPhase | null
  history: PhaseResult[]
  current: AgentInput
  gates: GateHistory
}
