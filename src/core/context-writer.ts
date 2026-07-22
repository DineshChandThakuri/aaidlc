import fs from 'fs-extra'
import path from 'path'
import type { AaidConfig } from '../types/config.types.js'
import { stackLabel } from '../types/config.types.js'
import type { StateCoordinator } from './state-coordinator.js'
import { syncImplementationArtifacts } from './status-writer.js'
import { ensureMemoryFile } from './memory-writer.js'

// Legacy markers — retained only so existing projects can be auto-migrated
// away from the in-CLAUDE.md injected block to the @-import model.
const CONTEXT_START = '<!-- aaid-context-start -->'
const CONTEXT_END   = '<!-- aaid-context-end -->'

// The lines aaid adds to a developer's CLAUDE.md. Live state lives in the
// framework-owned context file; accumulated knowledge lives in the memory file.
const IMPORT_CONTEXT = '@.aaid/context.md'
const IMPORT_MEMORY  = '@.aaid/memory.md'
const IMPORT_LINES   = [IMPORT_CONTEXT, IMPORT_MEMORY]

/**
 * Write the live project state into the framework-owned `.aaid/context.md`,
 * and ensure the developer's CLAUDE.md imports it via a single `@`-import line.
 *
 * Ownership split: aaid fully owns `.aaid/context.md` (rewritten on every
 * mutation); the developer owns CLAUDE.md and aaid touches it exactly once —
 * to add the import line. No marker surgery, no clobbering developer edits.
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
    const knownArtifacts = ['requirements', 'design', 'architecture', 'backlog', 'brd', 'prd']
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

    // ── Write the framework-owned context file (aaid owns this fully) ────────
    const aaidDir     = path.join(projectRoot, '.aaid')
    await fs.ensureDir(aaidDir)
    const contextPath = path.join(aaidDir, 'context.md')
    const fileHeader  =
      '<!-- Generated and owned by aaid — regenerated on every state mutation. Do not edit; changes are overwritten. -->\n\n'
    await fs.writeFile(contextPath, fileHeader + lines.join('\n') + '\n', 'utf8')

    // ── Seed the agent-written memory file (never overwritten once present) ───
    await ensureMemoryFile(projectRoot)

    // ── Ensure CLAUDE.md imports both (one-time; content never touched) ───────
    await ensureContextImport(projectRoot, config.project.name)

    await syncImplementationArtifacts(projectRoot, tracking, config.project.name)
  } catch {
    // Best-effort — never block the primary CLI operation
  }
}

/**
 * Guarantee the developer's CLAUDE.md pulls in `.aaid/context.md` (live state)
 * and `.aaid/memory.md` (accumulated knowledge) via `@`-imports. Idempotent:
 * adds only the missing import lines. If a legacy injected block is found, it is
 * stripped first. If CLAUDE.md does not exist, a minimal scaffold is created.
 *
 * Note: `@`-import is a Claude Code convention. Other agents (e.g. Copilot) can
 * reference the files directly — they exist for them regardless.
 */
async function ensureContextImport(projectRoot: string, projectName: string): Promise<void> {
  const claudeMdPath = path.join(projectRoot, 'CLAUDE.md')

  if (!(await fs.pathExists(claudeMdPath))) {
    const scaffold =
      `# ${projectName}\n\n` +
      `${IMPORT_LINES.join('\n')}\n\n` +
      `<!-- The lines above import aaid's live context (.aaid/context.md) and -->\n` +
      `<!-- accumulated project memory (.aaid/memory.md). This file is yours — -->\n` +
      `<!-- aaid never overwrites it. Add your conventions and notes below. -->\n\n` +
      `## Project notes\n\n`
    await fs.writeFile(claudeMdPath, scaffold, 'utf8')
    return
  }

  let content = await fs.readFile(claudeMdPath, 'utf8')
  let changed = false

  // Migrate away from the legacy injected block, if present.
  if (content.includes(CONTEXT_START)) {
    const startIdx = content.indexOf(CONTEXT_START)
    const endIdx   = content.indexOf(CONTEXT_END)
    const after    = endIdx !== -1 ? content.slice(endIdx + CONTEXT_END.length) : ''
    content        = (content.slice(0, startIdx) + after).replace(/\n{3,}/g, '\n\n').trimEnd() + '\n'
    changed = true
  }

  // Add any missing import lines, after a leading H1 if there is one.
  const missing = IMPORT_LINES.filter(line => !content.includes(line))
  if (missing.length > 0) {
    const out = content.split('\n')
    if (out[0]?.startsWith('# ')) {
      out.splice(1, 0, '', ...missing)
    } else {
      out.unshift(...missing, '')
    }
    content = out.join('\n')
    changed = true
  }

  if (changed) await fs.writeFile(claudeMdPath, content, 'utf8')
}

function bar(pct: number): string {
  const filled = Math.round(pct / 10)
  return '█'.repeat(filled) + '░'.repeat(10 - filled)
}
