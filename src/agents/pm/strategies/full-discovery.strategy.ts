import type { AIClient } from '../../../core/ai-client.js'
import type { ArtifactManager } from '../../../core/artifact-manager.js'
import type { AaidConfig } from '../../../types/config.types.js'
import type { ContextEnvelope, AgentOutput, PhaseResult, SDLCPhase } from '../../../types/agent.types.js'
import type { PmOutput, PmStrategy } from '../pm-strategy.interface.js'
import { RequirementsStrategy } from './requirements.strategy.js'
import { CompetitorAnalysisStrategy } from './competitor-analysis.strategy.js'
import { GtmStrategy } from './gtm.strategy.js'

/**
 * Appends a completed phase result to the envelope's history so that subsequent
 * strategies in the composite can see prior output as context.
 */
function appendToHistory(
  envelope: ContextEnvelope,
  phase: SDLCPhase,
  agentName: string,
  output: PmOutput
): ContextEnvelope {
  const agentOutput: AgentOutput = {
    agent: 'pm',
    content: output.content,
    sections: output.sections,
    metadata: { task: output.task, subAgent: agentName },
  }

  const phaseResult: PhaseResult = {
    phase,
    agent: 'pm',
    completedAt: new Date().toISOString(),
    output: agentOutput,
    gateResults: [],
  }

  return {
    ...envelope,
    history: [...envelope.history, phaseResult],
  }
}

/**
 * Merges multiple PmOutput instances into a single composite PmOutput. Each
 * sub-output's sections are namespaced with their task name to avoid key
 * collisions (e.g., "requirements:executive-summary").
 */
function mergeOutputs(outputs: PmOutput[]): PmOutput {
  const mergedSections: Record<string, string> = {}

  for (const output of outputs) {
    for (const [key, value] of Object.entries(output.sections)) {
      mergedSections[`${output.task}:${key}`] = value
    }
  }

  const mergedContent = outputs
    .map(o => `# ${o.task.toUpperCase()}\n\n${o.content}`)
    .join('\n\n---\n\n')

  return {
    task: 'full-discovery',
    content: mergedContent,
    sections: mergedSections,
  }
}

export class FullDiscoveryStrategy implements PmStrategy {
  readonly task = 'full-discovery'
  readonly aliases = ['discovery']
  readonly description = 'Requirements + competitor analysis + GTM in sequence'
  readonly artifactKind = undefined

  private readonly requirementsStrategy = new RequirementsStrategy()
  private readonly competitorAnalysisStrategy = new CompetitorAnalysisStrategy()
  private readonly gtmStrategy = new GtmStrategy()

  async execute(
    envelope: ContextEnvelope,
    config: AaidConfig,
    aiClient: AIClient,
    artifactManager: ArtifactManager
  ): Promise<PmOutput> {
    // Phase 1: Requirements
    const requirementsOutput = await this.requirementsStrategy.execute(
      envelope,
      config,
      aiClient,
      artifactManager
    )

    // Enrich envelope with requirements output so the next strategy has context
    const afterRequirements = appendToHistory(
      envelope,
      'requirements',
      'requirements',
      requirementsOutput
    )

    // Phase 2: Competitor Analysis — uses requirements context
    const competitorOutput = await this.competitorAnalysisStrategy.execute(
      afterRequirements,
      config,
      aiClient,
      artifactManager
    )

    // Enrich envelope with competitor analysis output
    const afterCompetitor = appendToHistory(
      afterRequirements,
      'competitor-analysis',
      'competitor-analysis',
      competitorOutput
    )

    // Phase 3: GTM — uses requirements + competitor analysis context
    const gtmOutput = await this.gtmStrategy.execute(
      afterCompetitor,
      config,
      aiClient,
      artifactManager
    )

    return mergeOutputs([requirementsOutput, competitorOutput, gtmOutput])
  }
}
