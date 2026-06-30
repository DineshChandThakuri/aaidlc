import fs from 'fs-extra'
import path from 'path'
import type { ProjectStatus, Epic, Story } from '../types/artifact.types.js'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function slugify(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 60)
}

// story key for sprint-status.yaml (kebab, git-diff friendly)
function storyKey(story: Story): string {
  return `${story.id}-${slugify(story.title)}`
}

function deriveEpicStatus(epic: Epic, stories: Story[]): string {
  const epicStories = stories.filter(s => s.epicId === epic.id)
  if (epicStories.length === 0) return 'backlog'
  const allDone     = epicStories.every(s => s.status === 'done')
  const anyActive   = epicStories.some(s => s.status === 'in-progress' || s.status === 'in-review')
  if (allDone)   return 'done'
  if (anyActive) return 'in-progress'
  const anyStarted = epicStories.some(s => s.status !== 'backlog')
  return anyStarted ? 'in-progress' : 'backlog'
}

function statusNote(tracking: ProjectStatus): string {
  const done       = tracking.stories.filter(s => s.status === 'done').length
  const total      = tracking.stories.length
  const inProgress = tracking.stories.filter(s => s.status === 'in-progress').length
  const blocked    = tracking.stories.filter(s => s.status === 'blocked').length
  const parts: string[] = [`${done}/${total} stories done`]
  if (inProgress > 0) parts.push(`${inProgress} in-progress`)
  if (blocked > 0)    parts.push(`${blocked} blocked`)
  return parts.join(', ')
}

// ---------------------------------------------------------------------------
// sprint-status.yaml
// ---------------------------------------------------------------------------

export async function writeSprintStatusYaml(
  projectRoot: string,
  tracking: ProjectStatus,
  projectName: string
): Promise<void> {
  const outPath = path.join(projectRoot, 'aaid_artifacts', 'sprint-status.yaml')
  await fs.ensureDir(path.dirname(outPath))

  const now     = new Date().toISOString().slice(0, 10)
  const updated = `${now} (${statusNote(tracking)})`

  const lines: string[] = []

  // ── File-level comments (mirrors BMAD convention) ────────────────────────
  lines.push(`# generated: ${now}`)
  lines.push(`# last_updated: ${updated}`)
  lines.push(`# project: ${projectName}`)
  lines.push(`# story_location: aaid_artifacts/implementation/<STORY-ID>/story.md`)
  lines.push('#')
  lines.push('# STATUS DEFINITIONS:')
  lines.push('# ====================')
  lines.push('# Epic status:')
  lines.push('#   - backlog:     No stories started yet')
  lines.push('#   - in-progress: At least one story active')
  lines.push('#   - done:        All stories completed')
  lines.push('#')
  lines.push('# Story status:')
  lines.push('#   - backlog:     Not yet started')
  lines.push('#   - in-progress: `aaid story start STORY-ID`')
  lines.push('#   - in-review:   `aaid story review STORY-ID`  (or auto via `aaid run dev --story`)')
  lines.push('#   - done:        `aaid story done STORY-ID`')
  lines.push('#   - blocked:     `aaid story block STORY-ID "reason"`')
  lines.push('#   - deferred:    `aaid sprint defer STORY-ID "reason"`')
  lines.push('')

  // ── Document-level metadata ───────────────────────────────────────────────
  lines.push(`generated: ${now}`)
  lines.push(`last_updated: ${updated}`)
  lines.push(`project: ${projectName}`)
  if (tracking.currentSprintId) {
    const sprint = tracking.sprints.find(s => s.id === tracking.currentSprintId)
    if (sprint) {
      lines.push(`active_sprint: ${sprint.id}  # "${sprint.goal}"`)
    }
  }
  lines.push(`story_location: aaid_artifacts/implementation/<STORY-ID>/story.md`)
  lines.push('')
  lines.push('development_status:')

  // ── Epics and their stories ───────────────────────────────────────────────
  const divider = '─'.repeat(61)
  const storiesWithoutEpic = tracking.stories.filter(s => !s.epicId || s.epicId === '')

  for (const epic of tracking.epics) {
    const epicStatus  = deriveEpicStatus(epic, tracking.stories)
    const epicStories = tracking.stories.filter(s => s.epicId === epic.id)

    lines.push('')
    lines.push(`  # ${divider}`)
    lines.push(`  # ${epic.id}: ${epic.title}`)
    lines.push(`  # ${divider}`)
    lines.push(`  ${epic.id}: ${epicStatus}`)

    for (const story of epicStories) {
      const key = storyKey(story)
      const pts = story.storyPoints != null ? `  # ${story.storyPoints} pts` : ''
      const blockNote = story.status === 'blocked' && story.blockedReason
        ? `  # BLOCKED: ${story.blockedReason.slice(0, 60)}`
        : ''
      lines.push(`  ${key}: ${story.status}${pts}${blockNote}`)
    }
  }

  // ── Stories not assigned to any epic ─────────────────────────────────────
  if (storiesWithoutEpic.length > 0) {
    lines.push('')
    lines.push(`  # ${divider}`)
    lines.push(`  # Unassigned stories`)
    lines.push(`  # ${divider}`)
    for (const story of storiesWithoutEpic) {
      const key = storyKey(story)
      lines.push(`  ${key}: ${story.status}`)
    }
  }

  lines.push('')

  await fs.writeFile(outPath, lines.join('\n'), 'utf8')
}

// ---------------------------------------------------------------------------
// Live per-story record  →  aaid_artifacts/implementation/{STORY-ID}/story.md
// ---------------------------------------------------------------------------

export async function writeStoryArtifact(
  projectRoot: string,
  story: Story,
  epic: Epic | undefined
): Promise<void> {
  const storyDir = path.join(projectRoot, 'aaid_artifacts', 'implementation', story.id)
  await fs.ensureDir(storyDir)

  const filePath = path.join(storyDir, 'story.md')

  const epicLine = epic
    ? `${epic.id} — ${epic.title}`
    : story.epicId || '—'

  const sprintLine = story.sprintId ?? '—'
  const ptsLine    = story.storyPoints != null ? String(story.storyPoints) : '—'
  const now        = story.updatedAt ?? new Date().toISOString()

  // Acceptance criteria — checked if story is done
  const criteriaLines = story.acceptanceCriteria.length > 0
    ? story.acceptanceCriteria.map((ac, i) => {
        const check = story.status === 'done' ? 'x' : ' '
        return `- [${check}] AC-${i + 1}: ${ac}`
      }).join('\n')
    : '_No acceptance criteria defined._'

  // Dates block
  const dateLines: string[] = [
    `- Created:      ${story.createdAt.slice(0, 16).replace('T', ' ')} UTC`,
    `- Last updated: ${now.slice(0, 16).replace('T', ' ')} UTC`,
  ]
  if (story.completedAt) {
    dateLines.push(`- Completed:    ${story.completedAt.slice(0, 16).replace('T', ' ')} UTC`)
  }

  // Blocker note
  const blockerSection = story.status === 'blocked' && story.blockedReason
    ? `\n## Blocker\n\n${story.blockedReason}\n`
    : ''

  // Deferred note
  const deferredSection = story.status === 'deferred' && story.deferredReason
    ? `\n## Deferred\n\n${story.deferredReason}\n`
    : ''

  const content = `---
story_id: ${story.id}
epic_id: ${story.epicId || '—'}
sprint: ${sprintLine}
status: ${story.status}
story_points: ${ptsLine}
${story.completedAt ? `completed_at: ${story.completedAt}` : `updated_at: ${now}`}
---

# ${story.id}: ${story.title}

| Field | Value |
|---|---|
| Epic | ${epicLine} |
| Sprint | ${sprintLine} |
| Status | **${story.status}** |
| Story points | ${ptsLine} |

## User Story

**As a** ${story.asA}
**I want** ${story.iWant}
**so that** ${story.soThat}

## Acceptance Criteria

${criteriaLines}
${blockerSection}${deferredSection}
## Dates

${dateLines.join('\n')}
`

  await fs.writeFile(filePath, content, 'utf8')
}

// ---------------------------------------------------------------------------
// Main sync — called from writeLiveContext after every state mutation
// ---------------------------------------------------------------------------

export async function syncImplementationArtifacts(
  projectRoot: string,
  tracking: ProjectStatus,
  projectName: string
): Promise<void> {
  await writeSprintStatusYaml(projectRoot, tracking, projectName)

  for (const story of tracking.stories) {
    const epic = tracking.epics.find(e => e.id === story.epicId)
    await writeStoryArtifact(projectRoot, story, epic)
  }
}
