import type { ContextEnvelope, SdlcState, SDLCPhase, PhaseResult, AgentOutput } from '../types/agent.types.js'
import type { AaidConfig } from '../types/config.types.js'
import type { StateCoordinator } from './state-coordinator.js'

export class ContextManager {
  constructor(private coordinator: StateCoordinator) {}

  async loadContext(config: AaidConfig): Promise<ContextEnvelope> {
    const state = await this.coordinator.load()
    return this.stateToEnvelope(state.sdlc, config)
  }

  async saveContext(envelope: ContextEnvelope): Promise<void> {
    await this.coordinator.mutate(s => {
      s.sdlc.phase   = envelope.phase
      s.sdlc.history = envelope.history
      s.sdlc.gates   = envelope.gates
    })
  }

  addPhaseResult(envelope: ContextEnvelope, result: PhaseResult): ContextEnvelope {
    return {
      ...envelope,
      history: [...envelope.history, result],
      phase: result.phase,
    }
  }

  getPhaseOutput(envelope: ContextEnvelope, phase: SDLCPhase): AgentOutput | null {
    return envelope.history.find(h => h.phase === phase)?.output ?? null
  }

  /** Serialise relevant prior outputs into a prompt-ready context string. */
  buildAgentContext(envelope: ContextEnvelope, agentName: string): string {
    if (envelope.history.length === 0) return 'No prior phase context available.'

    const relevantPhases: SDLCPhase[] = this.relevantPhasesFor(agentName)
    const relevant = envelope.history.filter(h => relevantPhases.includes(h.phase))

    if (relevant.length === 0) return 'No relevant prior phase context available.'

    return relevant
      .map(r => `### ${r.phase.toUpperCase()} (${r.agent} agent)\n${this.summarise(r.output)}`)
      .join('\n\n')
  }

  private relevantPhasesFor(agentName: string): SDLCPhase[] {
    const map: Record<string, SDLCPhase[]> = {
      pm:         [],
      architect:  ['requirements', 'competitor-analysis', 'gtm'],
      dev:        ['requirements', 'architecture'],
      qa:         ['requirements', 'architecture', 'development'],
      security:   ['requirements', 'architecture', 'development'],
      reviewer:   ['requirements', 'architecture', 'development', 'testing'],
      devops:     ['requirements', 'architecture'],
      docs:       ['requirements', 'architecture', 'development', 'testing', 'security', 'review'],
    }
    return map[agentName] ?? []
  }

  private summarise(output: AgentOutput): string {
    // Keep first 2000 chars to avoid exploding context
    return output.content.length > 2000
      ? output.content.slice(0, 2000) + '\n... [truncated]'
      : output.content
  }

  private stateToEnvelope(sdlc: SdlcState, config: AaidConfig): ContextEnvelope {
    return {
      project: {
        name:     config.project.name,
        stack:    config.project.framework && config.project.framework !== 'none'
          ? `${config.project.language} (${config.project.framework})`
          : config.project.language,
        patterns: config.project.patterns,
        standards: {
          stack: config.project.framework && config.project.framework !== 'none'
            ? `${config.project.language} (${config.project.framework})`
            : config.project.language,
          rules: {},
          banned: [],
        },
      },
      phase:   sdlc.phase,
      history: sdlc.history,
      current: { instruction: '' },
      gates:   sdlc.gates,
    }
  }
}
