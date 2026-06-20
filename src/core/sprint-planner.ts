import inquirer from 'inquirer'
import type { AIClient } from './ai-client.js'
import type { ArtifactManager } from './artifact-manager.js'
import type { TrackingManager } from './tracking-manager.js'
import { logger } from './logger.js'
import type { AaidConfig } from '../types/config.types.js'
import { stackLabel } from '../types/config.types.js'
import type { Epic, Story, Sprint } from '../types/artifact.types.js'

// ---------------------------------------------------------------------------
// Public interface
// ---------------------------------------------------------------------------

export interface SprintProposal {
  epics: Epic[]
  stories: Story[]
  suggestedSprint: Sprint
}

// ---------------------------------------------------------------------------
// SprintPlanner
// ---------------------------------------------------------------------------

export class SprintPlanner {
  constructor(
    private aiClient: AIClient,
    private artifactManager: ArtifactManager,
    private trackingManager: TrackingManager,
    private config: AaidConfig,
  ) {}

  // -------------------------------------------------------------------------
  // proposePlan
  // -------------------------------------------------------------------------

  async proposePlan(backlogContent: string): Promise<SprintProposal> {
    const systemPrompt = `You are an experienced agile coach helping a development team break a product backlog into sprint-ready items.

Your job:
1. Identify logical epics that group related work.
2. Break each epic into concrete user stories with clear acceptance criteria.
3. Estimate story points using the Fibonacci scale only: 1, 2, 3, 5, 8, 13.
4. Propose a focused first sprint with a coherent, single-sentence goal.
5. Only include stories in the sprint that together form a shippable increment.

Project context:
- Name: ${this.config.project.name}
- Stack: ${stackLabel(this.config)}
- Design patterns: ${this.config.project.patterns.join(', ')}

OUTPUT FORMAT — respond with exactly this structure, using these exact section headers:

## Epics

### EPIC-01: <title>
<description — 1–3 sentences>

### EPIC-02: <title>
<description>

(add as many epics as needed)

## Stories

### STORY-001 (EPIC-01)
**Title:** <title>
**As a** <role>
**I want** <goal>
**so that** <benefit>
**Story points:** <fibonacci number>
**Acceptance criteria:**
- AC-1: <criterion>
- AC-2: <criterion>

### STORY-002 (EPIC-01)
(repeat pattern)

(add as many stories as needed)

## Sprint 1

**Goal:** <one-sentence sprint goal>
**Start date:** <YYYY-MM-DD>
**End date:** <YYYY-MM-DD>
**Committed stories:** STORY-001, STORY-002, ...

Keep story descriptions concrete and testable. Do not include placeholders.`

    const userMessage = `Here is the product backlog to break down:\n\n${backlogContent}`

    const raw = await this.aiClient.complete(systemPrompt, userMessage, {
      maxTokens: 8192,
    })

    return this.parseProposal(raw, this.config)
  }

  // -------------------------------------------------------------------------
  // confirmAndCreate
  // -------------------------------------------------------------------------

  async confirmAndCreate(proposal: SprintProposal): Promise<void> {
    // Display the proposal to the user
    displayProposal(proposal)

    const { confirmed } = await inquirer.prompt<{ confirmed: boolean }>([
      {
        type: 'confirm',
        name: 'confirmed',
        message: `Create ${proposal.epics.length} epic(s), ${proposal.stories.length} story(s), and activate sprint "${proposal.suggestedSprint.id}"?`,
        default: false,
      },
    ])

    if (!confirmed) {
      logger.info('Skipped sprint planning. Backlog saved but no artifacts were created.')
      return
    }

    // Create epics
    for (const epic of proposal.epics) {
      await this.artifactManager.writeEpic(epic)
      await this.trackingManager.addEpic(epic)
    }

    // Create stories
    for (const story of proposal.stories) {
      await this.artifactManager.writeStory(story)
      await this.trackingManager.addStory(story)
    }

    // Create and activate the sprint
    await this.trackingManager.createSprint(proposal.suggestedSprint)
    await this.trackingManager.activateSprint(proposal.suggestedSprint.id)
    await this.artifactManager.writeSprint(proposal.suggestedSprint)

    // Log to daily log
    const storyCount = proposal.stories.length
    const epicCount = proposal.epics.length
    await this.artifactManager.appendDailyLog(
      `[pm] Sprint planning complete — created ${epicCount} epic(s) and ${storyCount} story(s). Sprint ${proposal.suggestedSprint.id} activated: "${proposal.suggestedSprint.goal}"`,
    )

    logger.success(
      `Sprint ${proposal.suggestedSprint.id} created and activated — ${epicCount} epic(s), ${storyCount} story(s) committed. Goal: "${proposal.suggestedSprint.goal}"`,
    )
  }

  // -------------------------------------------------------------------------
  // parseProposal (private)
  // -------------------------------------------------------------------------

  private parseProposal(raw: string, config: AaidConfig): SprintProposal {
    const now = new Date().toISOString()

    // -----------------------------------------------------------------------
    // Parse epics
    // -----------------------------------------------------------------------
    const epics: Epic[] = []
    const epicSection = extractSection(raw, '## Epics', '## Stories')

    const epicBlockRegex = /###\s+(EPIC-\d+):\s+(.+)\n([\s\S]*?)(?=###\s+EPIC-|\Z)/g
    let epicMatch: RegExpExecArray | null
    while ((epicMatch = epicBlockRegex.exec(epicSection)) !== null) {
      const id = epicMatch[1].trim()
      const title = epicMatch[2].trim()
      const description = epicMatch[3].trim()
      epics.push({
        id,
        title,
        description,
        status: 'backlog',
        storyIds: [],
        createdAt: now,
        updatedAt: now,
      })
    }

    // -----------------------------------------------------------------------
    // Parse stories
    // -----------------------------------------------------------------------
    const stories: Story[] = []
    const storySection = extractSection(raw, '## Stories', '## Sprint')

    const storyBlockRegex =
      /###\s+(STORY-\d+)\s+\((EPIC-\d+)\)\s*\n([\s\S]*?)(?=###\s+STORY-|\Z)/g
    let storyMatch: RegExpExecArray | null
    while ((storyMatch = storyBlockRegex.exec(storySection)) !== null) {
      const storyId = storyMatch[1].trim()
      const epicId = storyMatch[2].trim()
      const body = storyMatch[3]

      const titleMatch = body.match(/\*\*Title:\*\*\s*(.+)/)
      const asAMatch = body.match(/\*\*As a\*\*\s+(.+)/)
      const iWantMatch = body.match(/\*\*I want\*\*\s+(.+)/)
      const soThatMatch = body.match(/\*\*so that\*\*\s+(.+)/i)
      const pointsMatch = body.match(/\*\*Story points:\*\*\s*(\d+)/)

      const acSection = body.match(/\*\*Acceptance criteria:\*\*\s*\n([\s\S]*?)(?=\*\*|$)/)
      const acLines = acSection
        ? acSection[1]
            .split('\n')
            .map(l => l.replace(/^-\s+AC-\d+:\s*/, '').trim())
            .filter(l => l.length > 0)
        : []

      const rawPoints = pointsMatch ? parseInt(pointsMatch[1], 10) : 3
      const storyPoints = toFibonacci(rawPoints)

      stories.push({
        id: storyId,
        epicId,
        title: titleMatch ? titleMatch[1].trim() : storyId,
        asA: asAMatch ? asAMatch[1].trim() : 'user',
        iWant: iWantMatch ? iWantMatch[1].trim() : '',
        soThat: soThatMatch ? soThatMatch[1].trim() : '',
        acceptanceCriteria: acLines,
        status: 'backlog',
        storyPoints,
        createdAt: now,
        updatedAt: now,
      })

      // Register the story ID on the parent epic
      const parentEpic = epics.find(e => e.id === epicId)
      if (parentEpic && !parentEpic.storyIds.includes(storyId)) {
        parentEpic.storyIds.push(storyId)
      }
    }

    // -----------------------------------------------------------------------
    // Parse sprint
    // -----------------------------------------------------------------------
    const sprintSection = extractSection(raw, '## Sprint 1', '')

    const goalMatch = sprintSection.match(/\*\*Goal:\*\*\s*(.+)/)
    const startMatch = sprintSection.match(/\*\*Start date:\*\*\s*(\d{4}-\d{2}-\d{2})/)
    const endMatch = sprintSection.match(/\*\*End date:\*\*\s*(\d{4}-\d{2}-\d{2})/)
    const committedMatch = sprintSection.match(/\*\*Committed stories:\*\*\s*(.+)/)

    const committedStoryIds: string[] = committedMatch
      ? committedMatch[1]
          .split(',')
          .map(s => s.trim())
          .filter(s => /^STORY-\d+$/.test(s))
      : stories.map(s => s.id)

    const sprintNumber = 1
    const sprintId = `SPRINT-${String(sprintNumber).padStart(2, '0')}`

    const sprint: Sprint = {
      id: sprintId,
      number: sprintNumber,
      goal: goalMatch ? goalMatch[1].trim() : `Deliver first increment for ${config.project.name}`,
      startDate: startMatch ? startMatch[1] : now.slice(0, 10),
      endDate: endMatch ? endMatch[1] : offsetDays(now.slice(0, 10), 14),
      committedStoryIds,
      status: 'planned',
      createdAt: now,
    }

    // Assign sprintId to committed stories
    for (const story of stories) {
      if (committedStoryIds.includes(story.id)) {
        story.sprintId = sprintId
      }
    }

    return { epics, stories, suggestedSprint: sprint }
  }
}

// ---------------------------------------------------------------------------
// Module-private helpers
// ---------------------------------------------------------------------------

/** Extract text between two section headings (end heading is exclusive).
 *  If endHeading is empty, returns everything after startHeading. */
function extractSection(text: string, startHeading: string, endHeading: string): string {
  const startIdx = text.indexOf(startHeading)
  if (startIdx === -1) return ''
  const afterStart = text.slice(startIdx + startHeading.length)
  if (!endHeading) return afterStart
  const endIdx = afterStart.indexOf(endHeading)
  return endIdx === -1 ? afterStart : afterStart.slice(0, endIdx)
}

/** Snap a number to the nearest Fibonacci story-point value. */
function toFibonacci(n: number): number {
  const fib = [1, 2, 3, 5, 8, 13]
  return fib.reduce((prev, curr) =>
    Math.abs(curr - n) < Math.abs(prev - n) ? curr : prev,
  )
}

/** Add days to a YYYY-MM-DD date string. */
function offsetDays(dateStr: string, days: number): string {
  const d = new Date(dateStr)
  d.setDate(d.getDate() + days)
  return d.toISOString().slice(0, 10)
}

/** Print a human-readable summary of the proposal to stdout. */
function displayProposal(proposal: SprintProposal): void {
  const { epics, stories, suggestedSprint } = proposal

  console.log('\n========== Sprint Planning Proposal ==========\n')

  console.log(`Sprint: ${suggestedSprint.id}`)
  console.log(`Goal:   ${suggestedSprint.goal}`)
  console.log(`Dates:  ${suggestedSprint.startDate} → ${suggestedSprint.endDate}\n`)

  console.log(`Epics (${epics.length}):`)
  for (const epic of epics) {
    console.log(`  ${epic.id}: ${epic.title}`)
    console.log(`    ${epic.description}`)
  }

  console.log(`\nStories (${stories.length}):`)
  const totalPoints = stories.reduce((sum, s) => sum + (s.storyPoints ?? 0), 0)
  for (const story of stories) {
    const inSprint = suggestedSprint.committedStoryIds.includes(story.id) ? ' [sprint]' : ''
    console.log(
      `  ${story.id} (${story.epicId}) — ${story.title} [${story.storyPoints ?? '?'} pts]${inSprint}`,
    )
    for (const ac of story.acceptanceCriteria) {
      console.log(`    • ${ac}`)
    }
  }

  console.log(`\nTotal committed story points: ${totalPoints}`)
  console.log('==============================================\n')
}
