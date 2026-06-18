import fs from 'fs-extra'
import path from 'path'
import type { ArtifactKind, Epic, Story, Sprint, ChangelogEntry, DeferredItem } from '../types/artifact.types.js'

const PLANNING_FILENAMES: Record<string, string> = {
  'project-plan':       'project-plan.md',
  'roadmap':            'roadmap.md',
  'brd':                'brd.md',
  'prd':                'prd.md',
  'srs':                'srs.md',
  'architecture':       'architecture.md',
  'competitor-analysis':'competitor-analysis.md',
  'gtm':                'gtm.md',
  'backlog':            'backlog.md',
}

export class ArtifactManager {
  private artifactsRoot: string

  constructor(projectRoot: string) {
    this.artifactsRoot = path.join(projectRoot, 'aaid_artifacts')
  }

  async ensureStructure(): Promise<void> {
    await fs.ensureDir(path.join(this.artifactsRoot, 'planning', 'adrs'))
    await fs.ensureDir(path.join(this.artifactsRoot, 'implementation'))
    await fs.ensureDir(path.join(this.artifactsRoot, 'tracking', 'stories'))
    await fs.ensureDir(path.join(this.artifactsRoot, 'docs'))
    await fs.ensureFile(path.join(this.artifactsRoot, 'planning', '.gitkeep'))
    await fs.ensureFile(path.join(this.artifactsRoot, 'implementation', '.gitkeep'))
  }

  async todayFolder(): Promise<string> {
    const today = new Date().toISOString().slice(0, 10)
    const dir   = path.join(this.artifactsRoot, 'implementation', today)
    await fs.ensureDir(path.join(dir, 'epics'))
    await fs.ensureDir(path.join(dir, 'stories'))
    return dir
  }

  async writePlanningArtifact(kind: ArtifactKind, content: string): Promise<string> {
    const filename = PLANNING_FILENAMES[kind]
    if (!filename) throw new Error(`Unknown planning artifact kind: ${kind}`)
    const filePath = path.join(this.artifactsRoot, 'planning', filename)
    const now      = new Date().toISOString()
    const header   = `---\nartifact: ${kind}\ngenerated_by: aaid\ncreated: ${now}\nupdated: ${now}\nstatus: draft\n---\n\n`
    await fs.outputFile(filePath, header + content)
    return filePath
  }

  async readPlanningArtifact(kind: ArtifactKind): Promise<string | null> {
    const filename = PLANNING_FILENAMES[kind]
    if (!filename) return null
    const filePath = path.join(this.artifactsRoot, 'planning', filename)
    if (!(await fs.pathExists(filePath))) return null
    return fs.readFile(filePath, 'utf8')
  }

  async writeSprint(sprint: Sprint): Promise<string> {
    const today    = await this.todayFolder()
    const filePath = path.join(today, `sprint-${String(sprint.number).padStart(2, '0')}.md`)
    await fs.outputFile(filePath, this.renderSprint(sprint))
    return filePath
  }

  async writeEpic(epic: Epic): Promise<string> {
    const today    = await this.todayFolder()
    const filePath = path.join(today, 'epics', `${epic.id}.md`)
    await fs.outputFile(filePath, this.renderEpic(epic))
    return filePath
  }

  async writeStory(story: Story, options?: { implementationNotes?: string; satisfiedCriteria?: string[] }): Promise<string> {
    const today    = await this.todayFolder()
    const filePath = path.join(today, 'stories', `${story.id}.md`)
    await fs.outputFile(filePath, this.renderStory(story, options))
    return filePath
  }

  async updateStory(story: Story, updates: { implementationNotes?: string; satisfiedCriteria?: string[] }): Promise<void> {
    await this.writeStory(story, updates)
  }

  async appendDailyLog(entry: string): Promise<void> {
    const today    = await this.todayFolder()
    const filePath = path.join(today, 'daily-log.md')
    await fs.appendFile(filePath, `\n- ${new Date().toISOString().slice(11, 16)} ${entry}`)
  }

  async appendChangelog(entry: ChangelogEntry): Promise<void> {
    const today    = await this.todayFolder()
    const filePath = path.join(today, 'changelog.md')
    const line     = `- ${entry.description} (${entry.agent}, ${entry.timestamp.slice(11, 16)})\n`
    await fs.appendFile(filePath, line)
  }

  async appendDeferred(item: DeferredItem): Promise<void> {
    const today    = await this.todayFolder()
    const filePath = path.join(today, 'deferred.md')
    const row      = `| ${item.id} | ${item.originalId} | ${item.reason} | ${item.deferredFrom} | ${item.revisitBy ?? '-'} |\n`
    await fs.appendFile(filePath, row)
  }

  async writeADR(number: number, title: string, content: string): Promise<string> {
    const slug     = title.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '')
    const filename = `ADR-${String(number).padStart(3, '0')}-${slug}.md`
    const filePath = path.join(this.artifactsRoot, 'planning', 'adrs', filename)
    await fs.outputFile(filePath, content)
    return filePath
  }

  async nextAdrNumber(): Promise<number> {
    const adrsDir = path.join(this.artifactsRoot, 'planning', 'adrs')
    await fs.ensureDir(adrsDir)
    const files = await fs.readdir(adrsDir)
    const adrs  = files.filter(f => /^ADR-\d+/.test(f))
    return adrs.length + 1
  }

  private renderSprint(sprint: Sprint): string {
    return `---
artifact: sprint
id: ${sprint.id}
status: ${sprint.status}
start: ${sprint.startDate}
end: ${sprint.endDate}
---

# ${sprint.id} — ${sprint.goal}

## Goal
${sprint.goal}

## Committed stories
| Story | Status |
|-------|--------|
${sprint.committedStoryIds.map(id => `| ${id} | backlog |`).join('\n')}

## Progress: 0% (0/${sprint.committedStoryIds.length} done)
`
  }

  private renderEpic(epic: Epic): string {
    return `---
artifact: epic
id: ${epic.id}
status: ${epic.status}
created: ${epic.createdAt}
---

# ${epic.id}: ${epic.title}

${epic.description}

## Stories
${epic.storyIds.map(id => `- ${id}`).join('\n') || '_none yet_'}
`
  }

  private renderStory(story: Story, opts?: { implementationNotes?: string; satisfiedCriteria?: string[] }): string {
    const satisfied = opts?.satisfiedCriteria ?? []
    const acs = story.acceptanceCriteria
      .map((ac, i) => {
        const id      = `AC-${i + 1}`
        const checked = satisfied.includes(id) ? 'x' : ' '
        return `- [${checked}] ${id}: ${ac}`
      })
      .join('\n')

    return `---
artifact: story
id: ${story.id}
epic: ${story.epicId}
sprint: ${story.sprintId ?? 'unassigned'}
status: ${story.status}
story_points: ${story.storyPoints ?? '?'}
created: ${story.createdAt}
updated: ${story.updatedAt}
---

# ${story.id}: ${story.title}

**As a** ${story.asA}
**I want** ${story.iWant}
**so that** ${story.soThat}

## Acceptance criteria
${acs}

## Implementation notes
${opts?.implementationNotes ?? '_filled by dev agent_'}

## Gate results
_filled by gate runner_

## Status history
- ${story.createdAt.slice(0, 16)} — created (${story.status})
`
  }
}
