import path from 'node:path'
import { Command } from 'commander'
import ora from 'ora'
import { loadConfig } from '../../core/config-loader.js'
import { StateCoordinator } from '../../core/state-coordinator.js'
import { ContextManager } from '../../core/context-manager.js'
import { ArtifactManager } from '../../core/artifact-manager.js'
import { TrackingManager } from '../../core/tracking-manager.js'
import { StoryBridge } from '../../core/story-bridge.js'
import { createAIClient, keySourceFrom } from '../../core/ai-client.js'
import { logger } from '../../core/logger.js'
import { printWorkflowHint } from '../../core/next-steps.js'
import { PmAgent } from '../../agents/pm/pm.agent.js'
import { DesignerAgent } from '../../agents/designer.agent.js'
import { ArchitectAgent } from '../../agents/architect.agent.js'
import { DevAgent } from '../../agents/dev.agent.js'
import { QaAgent } from '../../agents/qa.agent.js'
import { SecurityAgent } from '../../agents/security.agent.js'
import { ReviewerAgent } from '../../agents/reviewer.agent.js'
import { DocsAgent } from '../../agents/docs.agent.js'
import { DevopsAgent } from '../../agents/devops.agent.js'
import type { BaseAgent } from '../../agents/base.agent.js'
import type { AaidConfig } from '../../types/config.types.js'
import type { ContextEnvelope } from '../../types/agent.types.js'

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export class MaxRetriesExceededError extends Error {
  constructor(
    public readonly gate: string,
    public readonly attempts: number,
    public readonly details: string
  ) {
    super(`Gate "${gate}" failed after ${attempts} attempt(s): ${details}`)
    this.name = 'MaxRetriesExceededError'
  }
}

// ---------------------------------------------------------------------------
// Agent factory
// ---------------------------------------------------------------------------

function buildAgent(
  name: string,
  config: AaidConfig,
  contextManager: ContextManager
): BaseAgent {
  const model = config.agents.model_overrides?.[name as import('../../types/config.types.js').AgentName] ?? config.agents.model
  const aiClient = createAIClient(
    config.agents.ai_provider,
    model,
    keySourceFrom(config.agents),
    config.agents.base_url
  )

  switch (name) {
    case 'pm':        return new PmAgent(config, aiClient, contextManager)
    case 'designer':  return new DesignerAgent(config, aiClient, contextManager)
    case 'architect': return new ArchitectAgent(config, aiClient, contextManager)
    case 'dev':       return new DevAgent(config, aiClient, contextManager)
    case 'qa':        return new QaAgent(config, aiClient, contextManager)
    case 'security':  return new SecurityAgent(config, aiClient, contextManager)
    case 'reviewer':  return new ReviewerAgent(config, aiClient, contextManager)
    case 'docs':      return new DocsAgent(config, aiClient, contextManager)
    case 'devops':    return new DevopsAgent(config, aiClient, contextManager)
    default:
      throw new Error(
        `Unknown agent: "${name}". Valid agents: pm, designer, architect, dev, qa, security, reviewer, docs, devops`
      )
  }
}

// ---------------------------------------------------------------------------
// Run PM task
// ---------------------------------------------------------------------------

async function runPmTask(
  task: string,
  product: string | undefined,
  config: AaidConfig,
  envelope: ContextEnvelope,
  contextManager: ContextManager
): Promise<void> {
  const projectRoot = process.cwd()
  const artifactManager = new ArtifactManager(projectRoot)
  const aiClient = createAIClient(
    config.agents.ai_provider,
    config.agents.model_overrides?.['pm'] ?? config.agents.model,
    keySourceFrom(config.agents),
    config.agents.base_url
  )
  const pmAgent = new PmAgent(config, aiClient, contextManager)

  // Inject product name into envelope context if provided
  const effectiveEnvelope: ContextEnvelope = product
    ? {
        ...envelope,
        current: { ...envelope.current, instruction: product },
      }
    : envelope

  logger.agent('pm', task)
  const output = await pmAgent.runTask(task, effectiveEnvelope, artifactManager)

  const written = artifactManager.takeWrittenPaths()

  await contextManager.saveContext(
    contextManager.addPhaseResult(envelope, {
      phase: mapTaskToPhase(task),
      agent: 'pm',
      completedAt: new Date().toISOString(),
      output,
      gateResults: [],
      filesTouched: written,
    })
  )

  // A task that declares an artifact but writes no file is a bug, not a success.
  // `--task requirements` did exactly that for six releases: it printed
  // "complete" and left planning/requirements/ absent. Fail loud instead.
  const declared = pmAgent.listTasks().find(
    s => s.task === task.toLowerCase() || s.aliases?.includes(task.toLowerCase())
  )
  if (declared?.artifactKind && written.length === 0) {
    logger.error(
      `PM task "${task}" declares the "${declared.artifactKind}" artifact but wrote no file. ` +
      `This is a bug in aaid — please report it.`
    )
    process.exit(1)
  }

  logger.success(`PM task "${task}" complete`)
  for (const file of written) process.stdout.write(`  ${file}\n`)
  printWorkflowHint(`pm-${task}`)
}

function mapTaskToPhase(task: string): import('../../types/agent.types.js').SDLCPhase {
  const map: Record<string, import('../../types/agent.types.js').SDLCPhase> = {
    requirements:          'requirements',
    'competitor-analysis': 'competitor-analysis',
    brd:                   'requirements',
    prd:                   'requirements',
    srs:                   'requirements',
    backlog:               'requirements',
    gtm:                   'gtm',
    'project-plan':        'requirements',
    roadmap:               'requirements',
  }
  return map[task] ?? 'requirements'
}

// ---------------------------------------------------------------------------
// Run dev story
// ---------------------------------------------------------------------------

async function runDevStory(
  storyId: string,
  config: AaidConfig,
  envelope: ContextEnvelope,
  contextManager: ContextManager
): Promise<void> {
  const projectRoot = process.cwd()
  const coordinator = new StateCoordinator(projectRoot)
  const artifactManager = new ArtifactManager(projectRoot)
  const trackingManager = new TrackingManager(coordinator)
  const bridge = new StoryBridge(coordinator, artifactManager, trackingManager)

  const spinner = ora(`Resolving story ${storyId}…`).start()

  try {
    // Resolve + validate
    const story = await bridge.resolve(storyId)
    await bridge.validate(story)
    spinner.succeed(`Story ${storyId} found: ${story.title}`)

    // Build dev context
    spinner.start('Building dev context…')
    const devCtx = await bridge.buildDevContext(story, envelope, config)
    spinner.succeed('Dev context ready')

    // Build the instruction / system prompt
    const instruction = bridge.buildStorySystemPrompt(devCtx, config)

    // Run the dev agent
    const aiClient = createAIClient(
      config.agents.ai_provider,
      config.agents.model_overrides?.['dev'] ?? config.agents.model,
      keySourceFrom(config.agents),
      config.agents.base_url
    )
    const devAgent = new DevAgent(config, aiClient, contextManager)
    logger.agent('dev', storyId)

    const output = await devAgent.run(envelope, instruction)

    // Parse + apply
    spinner.start('Applying dev output…')
    const devOutput = bridge.parseDevOutput(storyId, output.content)
    await bridge.applyDevOutput(devOutput)
    spinner.succeed(`Story ${storyId} implemented and moved to in-review`)
    printWorkflowHint('dev-story', { storyId })

    // Persist phase result, recording which files this run produced so that a
    // later commit can attribute only the files the agent actually touched.
    await contextManager.saveContext(
      contextManager.addPhaseResult(envelope, {
        phase: 'development',
        agent: 'dev',
        completedAt: new Date().toISOString(),
        output,
        gateResults: [],
        filesTouched: artifactManager.takeWrittenPaths(),
        storyId,
      })
    )
  } catch (err: unknown) {
    spinner.fail('Dev run failed')
    throw err
  }
}

// ---------------------------------------------------------------------------
// Run generic agent
// ---------------------------------------------------------------------------

/**
 * Where each non-PM agent's output is written. `dev` is absent deliberately: it
 * needs a story (`aaid run dev --story <ID>`), which routes to runDevStory and
 * writes source files plus an implementation record instead of a planning artifact.
 */
const AGENT_ARTIFACT_KINDS: Record<string, import('../../types/artifact.types.js').ArtifactKind | undefined> = {
  designer:  'design',
  architect: 'architecture',
  qa:        'test-strategy',
  security:  'threat-model',
  reviewer:  'code-review',
  docs:      'documentation',
  devops:    'deployment',
}

async function runAgent(
  agentName: string,
  config: AaidConfig,
  envelope: ContextEnvelope,
  contextManager: ContextManager
): Promise<void> {
  const agent = buildAgent(agentName, config, contextManager)

  const phaseMap: Record<string, import('../../types/agent.types.js').SDLCPhase> = {
    designer:  'design',
    architect: 'architecture',
    dev:       'development',
    qa:        'testing',
    security:  'security',
    reviewer:  'review',
    docs:      'documentation',
    devops:    'deployment',
  }

  const phase = phaseMap[agentName] ?? ('development' as import('../../types/agent.types.js').SDLCPhase)
  const instruction = contextManager.buildAgentContext(envelope, agentName)

  logger.agent(agentName)
  const output = await agent.run(envelope, instruction)

  // Persist the agent's output as an artifact. Before 1.15.0 this function never
  // constructed an ArtifactManager at all, so every non-PM agent produced output
  // that went into state history and nothing else — `aaid run architect` reported
  // success and left planning/architecture/ empty.
  const artifactManager = new ArtifactManager(process.cwd())
  const kind = AGENT_ARTIFACT_KINDS[agentName]
  let writtenPath: string | null = null

  if (kind) {
    writtenPath = await artifactManager.writePlanningArtifact(kind, output.content)
  }

  await contextManager.saveContext(
    contextManager.addPhaseResult(envelope, {
      phase,
      agent: agentName as import('../../types/config.types.js').AgentName,
      completedAt: new Date().toISOString(),
      output,
      gateResults: [],
      filesTouched: artifactManager.takeWrittenPaths(),
    })
  )

  if (writtenPath) {
    logger.success(`Agent "${agentName}" complete`)
    process.stdout.write(`  ${path.relative(process.cwd(), writtenPath)}\n`)
  } else {
    // No artifact home defined for this agent. Say so rather than printing a bare
    // success — a silent "complete" that produced no file is how the requirements
    // bug went unnoticed for six releases.
    logger.warn(`Agent "${agentName}" produced output, but aaid has no artifact location for it.`)
    process.stdout.write(
      '  Output is in .aaid/state.json history only. Use `aaid run dev --story <ID>` for\n' +
      '  implementation work, or the chat command for this agent.\n'
    )
  }

  const hintKey = agentName === 'designer'  ? 'designer'
    : agentName === 'architect' ? 'architect'
    : agentName === 'qa'      ? 'run-qa'
    : agentName === 'security'? 'run-security'
    : agentName === 'devops'  ? 'run-devops'
    : null
  if (hintKey) printWorkflowHint(hintKey)
}

// ---------------------------------------------------------------------------
// Register
// ---------------------------------------------------------------------------

export function registerRunCommand(program: Command): void {
  program
    .command('run <agent>')
    .description('Run an SDLC agent (pm | designer | architect | dev | qa | security | reviewer | docs | devops)')
    .option('-t, --task <task>', 'PM task to run (requirements | competitor-analysis | brd | prd | srs | backlog | gtm | project-plan | roadmap)')
    .option('-s, --story <storyId>', 'Story ID to implement (dev agent only, e.g. STORY-003)')
    .option('--product <description>', 'Product description for competitor-analysis / gtm tasks')
    .action(async (agentName: string, opts: { task?: string; story?: string; product?: string }) => {
      const spinner = ora(`Loading config…`).start()

      try {
        const config = await loadConfig()
        spinner.succeed('Config loaded')

        const projectRoot = process.cwd()
        const coordinator = new StateCoordinator(projectRoot)
        const contextManager = new ContextManager(coordinator)

        spinner.start('Loading context…')
        const envelope = await contextManager.loadContext(config)
        spinner.succeed('Context ready')

        // ----------------------------------------------------------------
        // Route to the right execution path
        // ----------------------------------------------------------------

        if (agentName === 'pm') {
          const task = opts.task ?? 'requirements'
          await runPmTask(task, opts.product, config, envelope, contextManager)
          return
        }

        if (agentName === 'dev' && opts.story) {
          try {
            await runDevStory(opts.story, config, envelope, contextManager)
          } catch (err: unknown) {
            if (err instanceof Error && err.name === 'MaxRetriesExceededError') {
              const e = err as MaxRetriesExceededError
              logger.error(`Gate failure after ${e.attempts} attempt(s): ${e.details}`)
              // Update story to blocked
              const trackingManager = new TrackingManager(coordinator)
              await trackingManager.updateStoryStatus(opts.story, 'blocked', {
                blockedReason: e.details,
              })
              logger.warn(`Story ${opts.story} marked as blocked`)
              process.exit(1)
            }
            throw err
          }
          return
        }

        await runAgent(agentName, config, envelope, contextManager)
      } catch (err: unknown) {
        spinner.fail('Run failed')
        if (err instanceof Error && err.name === 'MaxRetriesExceededError') {
          const e = err as MaxRetriesExceededError
          logger.error(`Gate "${e.gate}" failed after ${e.attempts} attempt(s).`)
          logger.error(e.details)
          process.exit(1)
        }
        logger.error(err instanceof Error ? err.message : String(err))
        process.exit(1)
      }
    })
}
