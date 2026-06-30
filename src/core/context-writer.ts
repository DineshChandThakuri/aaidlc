import fs from 'fs-extra'
import path from 'path'
import type { AaidConfig } from '../types/config.types.js'
import { stackLabel } from '../types/config.types.js'
import type { StateCoordinator } from './state-coordinator.js'
import { syncImplementationArtifacts } from './status-writer.js'

const CONTEXT_START = '<!-- aaid-context-start -->'
const CONTEXT_END   = '<!-- aaid-context-end -->'

/**
 * Write the live project state block into CLAUDE.md so Claude Code loads it
 * automatically on every session start — no re-analysis needed after restarts.
 *
 * Called as a best-effort side-effect after any CLI operation that mutates
 * state (sprint, story, epic, gate). Never throws — failures are silently
 * swallowed so they never block the primary CLI operation.
 */
export async function writeLiveContext(
  projectRoot: string,
  config: AaidConfig,
  coordinator: StateCoordinator
): Promise<void> {
  try {
    const state    = await coordinator.load()
    const tracking = state.tracking
    const now      = new Date()
    const lines: string[] = []

    // ── Header ──────────────────────────────────────────────────────────────
    lines.push('## aaid Live Context')
    lines.push('')
    lines.push(`**Project:** ${config.project.name} · ${stackLabel(config)}  `)
    lines.push(`**Updated:** ${now.toISOString().slice(0, 16).replace('T', ' ')} UTC`)
    lines.push('')

    // ── Active sprint ────────────────────────────────────────────────────────
    const activeSprint = tracking.currentSprintId
      ? tracking.sprints.find(s => s.id === tracking.currentSprintId)
      : null

    if (activeSprint) {
      const start      = new Date(activeSprint.startDate)
      const end        = new Date(activeSprint.endDate)
      const totalDays  = Math.max(1, Math.ceil((end.getTime() - start.getTime()) / 86_400_000))
      const elapsed    = Math.max(1, Math.ceil((now.getTime() - start.getTime()) / 86_400_000))
      const dayStr     = `Day ${Math.min(elapsed, totalDays)} of ${totalDays}`

      const sprintStories = tracking.stories.filter(
        s => activeSprint.committedStoryIds.includes(s.id)
      )
      const done       = sprintStories.filter(s => s.status === 'done')
      const inProgress = sprintStories.filter(s => s.status === 'in-progress')
      const inReview   = sprintStories.filter(s => s.status === 'in-review')
      const blocked    = sprintStories.filter(s => s.status === 'blocked')
      const pct        = tracking.progress.currentSprint

      lines.push('### Active Sprint')
      lines.push(`${activeSprint.id} · "${activeSprint.goal}" · ${dayStr}`)
      lines.push(`Progress: ${done.length}/${sprintStories.length} stories done (${pct}%)`)
      if (inProgress.length > 0) {
        const labels = inProgress.slice(0, 3).map(s => `${s.id} (${s.title})`).join(', ')
        lines.push(`In Progress: ${labels}`)
      }
      if (inReview.length > 0) {
        lines.push(`In Review: ${inReview.map(s => s.id).join(', ')}`)
      }
      if (blocked.length > 0) {
        const labels = blocked.slice(0, 3)
          .map(s => `${s.id} — ${s.blockedReason ?? 'no reason'}`)
          .join('; ')
        lines.push(`Blocked: ${labels}`)
      }
    } else {
      lines.push('### Sprint')
      lines.push('No active sprint. Run `aaid sprint plan` to create one.')
    }
    lines.push('')

    // ── Epic progress ────────────────────────────────────────────────────────
    if (tracking.epics.length > 0) {
      lines.push('### Epics')
      for (const epic of tracking.epics) {
        const pct        = tracking.progress.byEpic[epic.id] ?? 0
        const epicStories = tracking.stories.filter(s => s.epicId === epic.id)
        const epicDone   = epicStories.filter(s => s.status === 'done').length
        lines.push(`- ${epic.id} ${epic.title}: ${bar(pct)} ${pct}% (${epicDone}/${epicStories.length})`)
      }
      lines.push('')
    }

    // ── Active gate bypasses ─────────────────────────────────────────────────
    const bypasses = coordinator.getActiveBypasses()
    if (bypasses.length > 0) {
      lines.push('### Gate Bypasses')
      for (const b of bypasses) {
        const exp = b.expiresAt ? ` until ${b.expiresAt}` : ' (permanent)'
        lines.push(`- ${b.gate}: BYPASSED${exp} — ${b.reason}`)
      }
      lines.push('')
    }

    // ── Planning artifacts present on disk ───────────────────────────────────
    // New layout: planning/<base>/<base>.md  (co-located deliverable folders)
    const artifactsDir   = path.join(projectRoot, 'aaid_artifacts', 'planning')
    const knownArtifacts = ['requirements', 'architecture', 'backlog', 'brd', 'prd']
    const present: string[] = []
    for (const base of knownArtifacts) {
      if (await fs.pathExists(path.join(artifactsDir, base, `${base}.md`))) {
        present.push(base)
      }
    }
    if (present.length > 0) {
      lines.push('### Planning Artifacts')
      lines.push(present.map(a => `${a} ✓`).join(' · '))
      lines.push('')
    }

    // ── Write into CLAUDE.md ─────────────────────────────────────────────────
    const block        = `${CONTEXT_START}\n${lines.join('\n')}\n${CONTEXT_END}`
    const claudeMdPath = path.join(projectRoot, 'CLAUDE.md')

    if (await fs.pathExists(claudeMdPath)) {
      let content = await fs.readFile(claudeMdPath, 'utf8')
      if (content.includes(CONTEXT_START)) {
        const startIdx = content.indexOf(CONTEXT_START)
        const endIdx   = content.indexOf(CONTEXT_END)
        const after    = endIdx !== -1 ? content.slice(endIdx + CONTEXT_END.length) : ''
        content        = content.slice(0, startIdx) + block + after
      } else {
        content = content.trimEnd() + '\n\n' + block + '\n'
      }
      await fs.writeFile(claudeMdPath, content, 'utf8')
    } else {
      await fs.writeFile(claudeMdPath, block + '\n', 'utf8')
    }

    await syncImplementationArtifacts(projectRoot, tracking, config.project.name)
  } catch {
    // Best-effort — never block the primary CLI operation
  }
}

function bar(pct: number): string {
  const filled = Math.round(pct / 10)
  return '█'.repeat(filled) + '░'.repeat(10 - filled)
}
