import fs from 'fs-extra'
import path from 'path'
import type { StateCoordinator } from './state-coordinator.js'
import type { ArtifactManager } from './artifact-manager.js'
import type { TrackingManager } from './tracking-manager.js'
import { loadStandards, formatStandardsForPrompt } from '../standards/standards-loader.js'
import type { ContextEnvelope, AgentOutput, PhaseResult } from '../types/agent.types.js'
import type { Story, Epic, ChangelogEntry } from '../types/artifact.types.js'
import type { AaidConfig } from '../types/config.types.js'
import { stackLabel } from '../types/config.types.js'

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export class StoryNotFoundError extends Error {
  constructor(id: string) {
    super(`Story not found: ${id}`)
    this.name = 'StoryNotFoundError'
  }
}

export class StoryStateError extends Error {
  constructor(msg: string) {
    super(msg)
    this.name = 'StoryStateError'
  }
}

export class DevOutputParseError extends Error {
  constructor(storyId: string, msg: string) {
    super(`Failed to parse dev output for story ${storyId}: ${msg}`)
    this.name = 'DevOutputParseError'
  }
}

// ---------------------------------------------------------------------------
// Interfaces
// ---------------------------------------------------------------------------

export interface StoryDevContext {
  story: Story
  epic: Epic | null
  architectureContext: string
  standardsContext: string
  priorStoryContext: string
}

export interface DevAgentOutput {
  storyId: string
  sourceFile: { path: string; content: string }
  testFile: { path: string; content: string }
  implementationNotes: string
  satisfiedCriteria: string[]
  unsatisfiedCriteria: Array<{ id: string; reason: string }>
}

// ---------------------------------------------------------------------------
// StoryBridge
// ---------------------------------------------------------------------------

export class StoryBridge {
  constructor(
    private coordinator: StateCoordinator,
    private artifactManager: ArtifactManager,
    _trackingManager: TrackingManager,
  ) {}

  // -------------------------------------------------------------------------
  // resolve
  // -------------------------------------------------------------------------

  async resolve(storyId: string): Promise<Story> {
    const state = await this.coordinator.load()
    const story = state.tracking.stories.find(s => s.id === storyId)
    if (!story) {
      throw new StoryNotFoundError(storyId)
    }
    return story
  }

  // -------------------------------------------------------------------------
  // validate
  // -------------------------------------------------------------------------

  async validate(story: Story): Promise<void> {
    if (story.status === 'done') {
      throw new StoryStateError(
        `Story ${story.id} is already done and cannot be worked on again.`,
      )
    }
    if (story.status === 'blocked') {
      throw new StoryStateError(
        `Story ${story.id} is blocked${story.blockedReason ? `: ${story.blockedReason}` : ''}. Resolve the block before proceeding.`,
      )
    }
    if (story.status === 'deferred') {
      throw new StoryStateError(
        `Story ${story.id} is deferred${story.deferredReason ? `: ${story.deferredReason}` : ''}. Re-activate it before proceeding.`,
      )
    }
  }

  // -------------------------------------------------------------------------
  // buildDevContext
  // -------------------------------------------------------------------------

  async buildDevContext(
    story: Story,
    envelope: ContextEnvelope,
    config: AaidConfig,
  ): Promise<StoryDevContext> {
    // Find the parent epic
    const state = await this.coordinator.load()
    const epic = state.tracking.epics.find(e => e.id === story.epicId) ?? null

    // Extract architecture phase output from envelope history
    const archPhase: PhaseResult | undefined = envelope.history.find(
      p => p.phase === 'architecture',
    )
    const architectureContext = archPhase
      ? extractArchitectureContext(archPhase.output)
      : '_No architecture phase output found in history._'

    // Load and format standards
    const standards = loadStandards(config.project.language)
    const standardsContext = formatStandardsForPrompt(standards)

    // Summarise completed stories in the same epic
    const priorDoneStories = state.tracking.stories.filter(
      s => s.epicId === story.epicId && s.status === 'done' && s.id !== story.id,
    )
    const priorStoryContext =
      priorDoneStories.length === 0
        ? '_No prior completed stories in this epic._'
        : priorDoneStories
            .map(
              s =>
                `- **${s.id}**: ${s.title} — As a ${s.asA}, I want ${s.iWant}, so that ${s.soThat}`,
            )
            .join('\n')

    return {
      story,
      epic,
      architectureContext,
      standardsContext,
      priorStoryContext,
    }
  }

  // -------------------------------------------------------------------------
  // buildStorySystemPrompt
  // -------------------------------------------------------------------------

  buildStorySystemPrompt(ctx: StoryDevContext, config: AaidConfig): string {
    const { story, epic, architectureContext, standardsContext, priorStoryContext } = ctx

    const acLines = story.acceptanceCriteria
      .map((ac, i) => `  AC-${i + 1}. ${ac}`)
      .join('\n')

    const acStatusLines = story.acceptanceCriteria
      .map((ac, i) => `- [ ] AC-${i + 1}: ${ac}`)
      .join('\n')

    const epicBlock = epic
      ? `**Epic:** ${epic.id} — ${epic.title}\n${epic.description}`
      : '_No parent epic found._'

    return `You are an expert ${stackLabel(config)} developer implementing a user story as part of the ${config.project.name} project.

## Project
- **Name:** ${config.project.name}
- **Stack:** ${stackLabel(config)}
- **Design patterns:** ${config.project.patterns.join(', ')}

## Epic
${epicBlock}

## Story to implement
**ID:** ${story.id}
**Title:** ${story.title}

**User narrative:**
As a ${story.asA}, I want ${story.iWant}, so that ${story.soThat}.

## Acceptance criteria (your contract)
${acLines}

## Architecture context
${architectureContext}

## Coding standards
${standardsContext}

## Prior completed stories in this epic
${priorStoryContext}

## Instructions
- Implement only what the acceptance criteria require — no gold-plating.
- Follow every coding standard listed above exactly.
- Write a corresponding test file covering all acceptance criteria.
- Do not leave any TODO comments or placeholder logic.

## OUTPUT FORMAT

Respond with exactly these sections in order. Do not add extra sections.

## Source file
**Path:** \`<relative/path/to/source.ts>\`

\`\`\`${config.project.language}
// full source file content here
\`\`\`

## Test file
**Path:** \`<relative/path/to/source.test.ts>\`

\`\`\`${config.project.language}
// full test file content here
\`\`\`

## Implementation notes
<prose describing key decisions, trade-offs, and anything the reviewer should know>

## Acceptance criteria status
${acStatusLines}

For each AC mark [x] if satisfied or [ ] if not, followed by a brief reason on the same line.
Example: \`- [x] AC-1: implemented via XyzService.handle()\`
Example: \`- [ ] AC-2: requires external OAuth provider not yet integrated\``
  }

  // -------------------------------------------------------------------------
  // parseDevOutput
  // -------------------------------------------------------------------------

  parseDevOutput(storyId: string, raw: string): DevAgentOutput {
    // --- Source file ---
    const sourceMatch = raw.match(
      /^##\s+Source file\s*\n\*\*Path:\*\*\s*`([^`]+)`[\s\S]*?```[^\n]*\n([\s\S]*?)```/m,
    )
    if (!sourceMatch) {
      throw new DevOutputParseError(storyId, 'Missing "## Source file" section with Path and code block.')
    }
    const sourceFilePath = sourceMatch[1].trim()
    const sourceContent = sourceMatch[2]

    // --- Test file ---
    const testMatch = raw.match(
      /^##\s+Test file\s*\n\*\*Path:\*\*\s*`([^`]+)`[\s\S]*?```[^\n]*\n([\s\S]*?)```/m,
    )
    if (!testMatch) {
      throw new DevOutputParseError(storyId, 'Missing "## Test file" section with Path and code block.')
    }
    const testFilePath = testMatch[1].trim()
    const testContent = testMatch[2]

    // --- Implementation notes ---
    const notesMatch = raw.match(/^##\s+Implementation notes\s*\n([\s\S]*?)(?=^##\s|\Z)/m)
    const implementationNotes = notesMatch ? notesMatch[1].trim() : ''

    // --- Acceptance criteria status ---
    const acSection = raw.match(/^##\s+Acceptance criteria status\s*\n([\s\S]*?)(?=^##\s|\Z)/m)
    const acText = acSection ? acSection[1] : ''

    const satisfiedCriteria: string[] = []
    const unsatisfiedCriteria: Array<{ id: string; reason: string }> = []

    const acLineRegex = /^-\s+\[([x ])\]\s+(AC-\d+):?\s*(.*)/gim
    let acMatch: RegExpExecArray | null
    while ((acMatch = acLineRegex.exec(acText)) !== null) {
      const checked = acMatch[1].toLowerCase() === 'x'
      const acId = acMatch[2].trim()
      const reason = acMatch[3].trim()
      if (checked) {
        satisfiedCriteria.push(acId)
      } else {
        unsatisfiedCriteria.push({ id: acId, reason: reason || 'Not satisfied' })
      }
    }

    return {
      storyId,
      sourceFile: { path: sourceFilePath, content: sourceContent },
      testFile: { path: testFilePath, content: testContent },
      implementationNotes,
      satisfiedCriteria,
      unsatisfiedCriteria,
    }
  }

  // -------------------------------------------------------------------------
  // applyDevOutput
  // -------------------------------------------------------------------------

  async applyDevOutput(output: DevAgentOutput): Promise<void> {
    // 1. Write source and test files to disk. Registered with the artifact manager
    //    so commit attribution can tell these files came from an agent run.
    await fs.outputFile(output.sourceFile.path, output.sourceFile.content)
    await fs.outputFile(output.testFile.path, output.testFile.content)
    this.artifactManager.noteWrite(output.sourceFile.path)
    this.artifactManager.noteWrite(output.testFile.path)

    // 2. Retrieve the current story object for artifact updates
    const story = await this.resolve(output.storyId)

    // 3. Update story markdown via artifactManager
    await this.artifactManager.updateStory(story, {
      implementationNotes: output.implementationNotes,
      satisfiedCriteria: output.satisfiedCriteria,
    })

    // 4. Update tracking atomically — status → 'in-review'
    const now = new Date().toISOString()
    await this.coordinator.mutate(state => {
      const tracked = state.tracking.stories.find(s => s.id === output.storyId)
      if (tracked) {
        tracked.status = 'in-review'
        tracked.updatedAt = now
      }
      state.tracking.lastUpdated = now
    })

    // 5. Append changelog entry
    const changelogEntry: ChangelogEntry = {
      timestamp: now,
      type: 'changed',
      description: `Story ${output.storyId} implemented and moved to in-review. Source: ${path.basename(output.sourceFile.path)}`,
      relatedItem: output.storyId,
      agent: 'dev',
    }
    await this.artifactManager.appendChangelog(changelogEntry)

    // 6. Append daily log entry
    const satisfied = output.satisfiedCriteria.length
    const unsatisfied = output.unsatisfiedCriteria.length
    await this.artifactManager.appendDailyLog(
      `[dev] ${output.storyId} implemented — ${satisfied} AC(s) satisfied, ${unsatisfied} unsatisfied. Files: ${output.sourceFile.path}, ${output.testFile.path}`,
    )
  }
}

// ---------------------------------------------------------------------------
// Helpers (module-private)
// ---------------------------------------------------------------------------

function extractArchitectureContext(output: AgentOutput): string {
  // Prefer dedicated sections if present
  const preferred = ['## System design', '## Architecture', '## Overview', '## Components']
  for (const heading of preferred) {
    const key = heading.replace(/^#+\s*/, '')
    if (output.sections[key]) return output.sections[key].trim()
  }
  // Fall back to raw content, capped at 3000 chars to avoid bloating the prompt
  return output.content.slice(0, 3000).trim()
}
