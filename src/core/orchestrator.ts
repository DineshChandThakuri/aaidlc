import type { SDLCPhase, ContextEnvelope, PhaseResult, AgentOutput } from '../types/agent.types.js'
import type { AaidConfig, AgentName } from '../types/config.types.js'
import type { GateResult } from '../types/gate.types.js'
import { DesignReviewGate } from '../gates/design-review.gate.js'
import { UxReviewGate } from '../gates/ux-review.gate.js'
import { CodeStandardsGate } from '../gates/code-standards.gate.js'
import { TestCoverageGate } from '../gates/test-coverage.gate.js'
import { SecurityScanGate } from '../gates/security-scan.gate.js'
import { DesignerAgent } from '../agents/designer.agent.js'
import { ArchitectAgent } from '../agents/architect.agent.js'
import { DevAgent } from '../agents/dev.agent.js'
import { QaAgent } from '../agents/qa.agent.js'
import { SecurityAgent } from '../agents/security.agent.js'
import { ReviewerAgent } from '../agents/reviewer.agent.js'
import { DevopsAgent } from '../agents/devops.agent.js'
import { DocsAgent } from '../agents/docs.agent.js'
import { PmAgent } from '../agents/pm/pm.agent.js'
import { BaseAgent } from '../agents/base.agent.js'
import { GateRunner } from './gate-runner.js'
import { ContextManager } from './context-manager.js'
import { StateCoordinator } from './state-coordinator.js'
import { ArtifactManager } from './artifact-manager.js'
import { gatesForPhase } from './phase-gate-map.js'
import { createAIClient, keySourceFrom } from './ai-client.js'
import type { AIClient } from './ai-client.js'
import { logger } from './logger.js'

// Union type for the agents that extend BaseAgent directly (non-PM agents)
type BaseAgentLike = BaseAgent | PmAgent

export class MaxRetriesExceededError extends Error {
  readonly name = 'MaxRetriesExceededError'

  constructor(
    public readonly phase: SDLCPhase,
    public readonly attempts: number,
    public readonly failedGates: GateResult[]
  ) {
    super(
      `Phase "${phase}" failed to pass gates after ${attempts} attempt(s). ` +
      `Failed gates: ${failedGates.map(g => g.gate).join(', ')}`
    )
  }
}

export class Orchestrator {
  private gateRunner: GateRunner
  private contextManager: ContextManager
  private artifactManager: ArtifactManager
  private aiClient: AIClient

  // Agent instances (lazy-instantiated via resolveAgent)
  private agents: Map<AgentName, BaseAgentLike> | null = null

  constructor(
    private readonly coordinator: StateCoordinator,
    private readonly config: AaidConfig,
    readonly projectRoot: string
  ) {
    // Create AI client from config
    this.aiClient = createAIClient(
      config.agents.ai_provider,
      config.agents.model,
      keySourceFrom(config.agents),
      config.agents.base_url
    )

    // Create gate runner and register all 4 gates
    this.gateRunner = new GateRunner()
    this.gateRunner.register(new DesignReviewGate())
    this.gateRunner.register(new UxReviewGate())
    this.gateRunner.register(new CodeStandardsGate())
    this.gateRunner.register(new TestCoverageGate())
    this.gateRunner.register(new SecurityScanGate())

    // Create managers
    this.contextManager = new ContextManager(coordinator)
    this.artifactManager = new ArtifactManager(projectRoot)
  }

  async runPhase(phase: SDLCPhase, instruction: string): Promise<AgentOutput> {
    logger.phase(phase)

    // 1. Load context envelope
    const envelope = await this.contextManager.loadContext(this.config)
    envelope.current = { instruction, task: undefined }

    // 2. Resolve and run the agent for this phase
    const agent = this.resolveAgent(phase)
    let output = await this.runAgentOnEnvelope(agent, envelope, instruction)

    // 3. Retry loop — run gates and remediate failures up to maxRetries times
    const maxRetries = this.config.gates.maxRetries
    const gateRefs = gatesForPhase(phase, this.config)
    let gateResults: GateResult[] = []
    let failedGates: GateResult[] = []
    let attempt = 1

    if (gateRefs.length > 0) {
      // Build the initial envelope with agent output injected so gates can inspect it
      const phaseEnvelope = this.buildEnvelopeWithOutput(envelope, phase, output)

      // First pass: run all gates
      gateResults = await this.gateRunner.runSequential(gateRefs, phaseEnvelope, this.config)
      failedGates = gateResults.filter(r => !r.passed)

      while (failedGates.length > 0 && attempt < maxRetries) {
        attempt++
        logger.warn(
          `Phase "${phase}" — gate failures on attempt ${attempt - 1}/${maxRetries}. ` +
          `Remediating: ${failedGates.map(g => g.gate).join(', ')}`
        )

        // Build remediation prompt and re-run the agent
        const remediationPrompt = this.buildRemediationPrompt(failedGates, attempt, maxRetries)
        output = await this.runAgentOnEnvelope(
          agent,
          phaseEnvelope,
          `${instruction}\n\n${remediationPrompt}`
        )

        // On retry: only re-run the previously failing gates
        const failedGateNames = failedGates.map(g => g.gate)
        const retryResults = await this.gateRunner.runSequential(
          gateRefs,
          this.buildEnvelopeWithOutput(phaseEnvelope, phase, output),
          this.config,
          failedGateNames
        )

        // Merge: replace results for re-run gates, keep passed results from prior runs
        for (const retryResult of retryResults) {
          const idx = gateResults.findIndex(r => r.gate === retryResult.gate)
          if (idx !== -1) {
            gateResults[idx] = retryResult
          } else {
            gateResults.push(retryResult)
          }
        }

        failedGates = gateResults.filter(r => !r.passed)
      }

      // 4. If still failing after maxRetries attempts: throw
      if (failedGates.length > 0) {
        throw new MaxRetriesExceededError(phase, attempt, failedGates)
      }
    }

    // 5. Save phase result to state atomically
    const phaseResult: PhaseResult = {
      phase,
      agent:       output.agent,
      completedAt: new Date().toISOString(),
      output,
      gateResults,
    }

    await this.coordinator.mutate(state => {
      state.sdlc.phase = phase
      state.sdlc.history = [...state.sdlc.history, phaseResult]
      // Update gate history with the latest results
      for (const result of gateResults) {
        state.sdlc.gates.lastRun[result.gate] = result.timestamp
        state.sdlc.gates.results[result.gate] = result
      }
    })

    logger.success(`Phase "${phase}" completed successfully.`)
    return output
  }

  async runAgent(agentName: AgentName, instruction: string, task?: string): Promise<AgentOutput> {
    logger.agent(agentName, task ?? instruction.slice(0, 60))
    const envelope = await this.contextManager.loadContext(this.config)
    envelope.current = { instruction, task }
    const agent = this.resolveAgent(agentName)
    return this.runAgentOnEnvelope(agent, envelope, instruction)
  }

  async runAll(startFrom?: SDLCPhase): Promise<void> {
    // Build the sequence of phases to execute
    const allPhases: SDLCPhase[] = [
      'requirements',
      ...(this.config.discovery?.competitor_analysis ? ['competitor-analysis' as SDLCPhase] : []),
      ...(this.config.discovery?.gtm_strategy        ? ['gtm' as SDLCPhase]                 : []),
      'design',
      'architecture',
      'development',
      'testing',
      'security',
      'review',
      'documentation',
      'deployment',
    ]

    const startIndex = startFrom !== undefined
      ? allPhases.indexOf(startFrom)
      : 0

    if (startIndex === -1) {
      throw new Error(`Unknown start phase: "${startFrom}"`)
    }

    const phases = allPhases.slice(startIndex)

    for (const phase of phases) {
      await this.runPhase(phase, `Execute the ${phase} phase for project "${this.config.project.name}".`)
    }

    logger.success('All phases completed successfully.')
  }

  private resolveAgent(phaseOrAgent: SDLCPhase | AgentName): BaseAgentLike {
    // Lazy-create agent instances on first call
    if (this.agents === null) {
      this.agents = this.buildAgents()
    }

    // Direct agent name lookup
    if (this.agents.has(phaseOrAgent as AgentName)) {
      return this.agents.get(phaseOrAgent as AgentName)!
    }

    // Phase-to-agent mapping
    const phaseAgentMap: Record<SDLCPhase, AgentName> = {
      'requirements':        'pm',
      'competitor-analysis': 'pm',
      'gtm':                 'pm',
      'design':              'designer',
      'architecture':        'architect',
      'development':         'dev',
      'testing':             'qa',
      'security':            'security',
      'review':              'reviewer',
      'documentation':       'docs',
      'deployment':          'devops',
    }

    const agentName = phaseAgentMap[phaseOrAgent as SDLCPhase]
    if (agentName === undefined) {
      throw new Error(`No agent mapped for phase/name: "${phaseOrAgent}"`)
    }

    const agent = this.agents.get(agentName)
    if (agent === undefined) {
      throw new Error(`Agent "${agentName}" is not registered`)
    }

    return agent
  }

  private buildRemediationPrompt(
    failed: GateResult[],
    attempt: number,
    maxRetries: number
  ): string {
    const lines: string[] = [
      `--- REMEDIATION REQUEST (attempt ${attempt} of ${maxRetries}) ---`,
      '',
      'The following quality gates failed. Fix ONLY the listed issues.',
      'Produce your output in exactly the same format as your previous response.',
      'Do not alter sections that already passed.',
      '',
    ]

    for (const gate of failed) {
      lines.push(`## Gate: ${gate.gate}`)
      if (gate.reason !== undefined) {
        lines.push(`Failure reason: ${gate.reason}`)
      }
      if (gate.remediations !== undefined && gate.remediations.length > 0) {
        lines.push('Required fixes:')
        for (const r of gate.remediations) {
          lines.push(`  - ${r}`)
        }
      }
      // Surface individual evidence items with remediations
      const failedEvidence = gate.evidence.filter(e => !e.passed)
      if (failedEvidence.length > 0) {
        lines.push('Failing checks:')
        for (const ev of failedEvidence) {
          lines.push(`  - [${ev.severity.toUpperCase()}] ${ev.check}: ${ev.detail}`)
          if (ev.remediation !== undefined) {
            for (const r of ev.remediation) {
              lines.push(`      → ${r}`)
            }
          }
        }
      }
      lines.push('')
    }

    lines.push(`--- END OF REMEDIATION REQUEST (${maxRetries - attempt} retries remaining) ---`)
    return lines.join('\n')
  }

  private async runAgentOnEnvelope(
    agent: BaseAgentLike,
    envelope: ContextEnvelope,
    instruction: string
  ): Promise<AgentOutput> {
    // PmAgent has a different interface — use runTask if task is set, otherwise run()
    if (agent instanceof PmAgent && envelope.current.task !== undefined) {
      return agent.runTask(envelope.current.task, envelope, this.artifactManager)
    }
    // All agents (including PmAgent falling back) use BaseAgent.run()
    return (agent as BaseAgent).run(envelope, instruction)
  }

  private buildEnvelopeWithOutput(
    base: ContextEnvelope,
    phase: SDLCPhase,
    output: AgentOutput
  ): ContextEnvelope {
    // Build a temporary PhaseResult so gates can inspect the current output
    const tempResult: PhaseResult = {
      phase,
      agent:       output.agent,
      completedAt: new Date().toISOString(),
      output,
      gateResults: [],
    }
    return this.contextManager.addPhaseResult(base, tempResult)
  }

  private buildAgents(): Map<AgentName, BaseAgentLike> {
    const args: ConstructorParameters<typeof BaseAgent> = [
      this.config,
      this.aiClient,
      this.contextManager,
    ]

    const map = new Map<AgentName, BaseAgentLike>()
    map.set('pm',       new PmAgent(...args))
    map.set('designer', new DesignerAgent(...args))
    map.set('architect',new ArchitectAgent(...args))
    map.set('dev',      new DevAgent(...args))
    map.set('qa',       new QaAgent(...args))
    map.set('security', new SecurityAgent(...args))
    map.set('reviewer', new ReviewerAgent(...args))
    map.set('devops',   new DevopsAgent(...args))
    map.set('docs',     new DocsAgent(...args))
    return map
  }
}
