import type { ArtifactManager } from '../../core/artifact-manager.js'
import type { ContextEnvelope, AgentOutput } from '../../types/agent.types.js'
import { BaseAgent } from '../base.agent.js'
import { buildPmRegistry } from './pm-strategy-registry.js'
import type { PmStrategy } from './pm-strategy.interface.js'
import { RequirementsStrategy } from './strategies/requirements.strategy.js'
import { CompetitorAnalysisStrategy } from './strategies/competitor-analysis.strategy.js'
import { GtmStrategy } from './strategies/gtm.strategy.js'
import { ProjectPlanStrategy } from './strategies/project-plan.strategy.js'
import { RoadmapStrategy } from './strategies/roadmap.strategy.js'
import { BrdStrategy } from './strategies/brd.strategy.js'
import { PrdStrategy } from './strategies/prd.strategy.js'
import { SrsStrategy } from './strategies/srs.strategy.js'
import { BacklogStrategy } from './strategies/backlog.strategy.js'
import { FullDiscoveryStrategy } from './strategies/full-discovery.strategy.js'

export class UnknownPmTaskError extends Error {
  constructor(task: string, available: string[]) {
    super(
      `Unknown PM task: "${task}". Available tasks: ${available.join(', ')}`
    )
    this.name = 'UnknownPmTaskError'
  }
}

export class PmAgent extends BaseAgent {
  readonly name = 'pm' as const
  readonly role = 'Product Manager — requirements, discovery, and planning artefacts'

  private readonly registry: Map<string, PmStrategy>
  private readonly uniqueStrategies: PmStrategy[]

  constructor(
    ...args: ConstructorParameters<typeof BaseAgent>
  ) {
    super(...args)

    this.uniqueStrategies = [
      new RequirementsStrategy(),
      new CompetitorAnalysisStrategy(),
      new GtmStrategy(),
      new ProjectPlanStrategy(),
      new RoadmapStrategy(),
      new BrdStrategy(),
      new PrdStrategy(),
      new SrsStrategy(),
      new BacklogStrategy(),
      new FullDiscoveryStrategy(),
    ]

    this.registry = buildPmRegistry(this.uniqueStrategies)
  }

  /**
   * BaseAgent.buildSystemPrompt is called only when run() is used directly.
   * PmAgent uses runTask() instead, so this returns a generic PM role description.
   */
  buildSystemPrompt(_envelope: ContextEnvelope): string {
    return (
      'You are an expert Product Manager and Business Analyst embedded in an AI-assisted SDLC ' +
      'pipeline. You produce world-class requirements, strategy, and planning artefacts that bridge ' +
      'business vision and engineering execution. You write in clear, structured Markdown with ' +
      'numbered identifiers so every output is traceable and reviewable.'
    )
  }

  /**
   * Resolves the strategy for the given task name or alias, then executes it.
   * The ArtifactManager must be injected because BaseAgent does not hold one.
   */
  async runTask(
    task: string,
    envelope: ContextEnvelope,
    artifactManager: ArtifactManager
  ): Promise<AgentOutput> {
    const key = task.toLowerCase()
    const strategy = this.registry.get(key)

    if (!strategy) {
      throw new UnknownPmTaskError(task, this.listTasks().map(s => s.task))
    }

    const pmOutput = await strategy.execute(
      envelope,
      this.config,
      this.aiClient,
      artifactManager
    )

    return {
      agent: this.name,
      content: pmOutput.content,
      sections: pmOutput.sections,
      metadata: {
        task: pmOutput.task,
        artifactKind: strategy.artifactKind ?? null,
      },
    }
  }

  /**
   * Returns the deduplicated list of registered strategies (one entry per strategy,
   * regardless of how many aliases it has).
   */
  listTasks(): PmStrategy[] {
    return this.uniqueStrategies
  }
}
