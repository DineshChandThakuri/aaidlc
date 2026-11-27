import type { AaidState } from './state-coordinator.js'
import type { PhaseResult } from '../types/agent.types.js'
import type { AgentWrite } from './agent-writes.js'
import {
  type Attribution,
  type AssistanceLevel,
  TRAILER_KEYS,
  isAssistanceLevel,
} from '../types/attribution.types.js'

/**
 * Turns recorded agent activity into a per-commit attribution.
 * See docs/adr/ADR-001-ai-assistance-attribution.md.
 */

export interface DetectInput {
  state: AaidState | null
  /** Repo-relative paths currently staged. */
  stagedPaths: string[]
  /** ISO date of HEAD. Agent runs after this are candidates for this commit. */
  headCommitDate?: string
  /** aaid version doing the stamping. */
  version: string
  /**
   * Explicit level from the caller. Always wins: it is the only way to correct a
   * detection, and the only way to reach a level the evidence cannot show.
   */
  declaredLevel?: AssistanceLevel
  /**
   * Raw agent-write ledger. Filtered against HEAD here, the same way `history`
   * is, so a write already carried by an earlier commit cannot be claimed twice.
   */
  agentWrites?: AgentWrite[]
}

/** Agents whose output is code or artifacts committed to the repo. */
function agentsFrom(entries: PhaseResult[]): string[] {
  return [...new Set(entries.map(e => e.agent))].sort()
}

/**
 * Normalises a path for comparison. Agent-recorded paths may be absolute or
 * use OS separators; git always reports repo-relative with forward slashes.
 */
function normalise(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase()
}

function intersects(filesTouched: string[], stagedPaths: Set<string>): boolean {
  return filesTouched.some(f => {
    const n = normalise(f)
    if (stagedPaths.has(n)) return true
    // Agent may have recorded an absolute path; match on suffix.
    for (const staged of stagedPaths) {
      if (n.endsWith('/' + staged) || staged.endsWith('/' + n)) return true
    }
    return false
  })
}

/** History entries recorded after HEAD — i.e. not already committed. */
function entriesSinceHead(state: AaidState, headCommitDate?: string): PhaseResult[] {
  const history = state.sdlc?.history ?? []
  if (!headCommitDate) return history

  const cutoff = new Date(headCommitDate).getTime()
  if (!Number.isFinite(cutoff)) return history

  return history.filter(e => {
    const t = new Date(e.completedAt).getTime()
    return Number.isFinite(t) && t > cutoff
  })
}

/**
 * Ledger entries recorded after HEAD whose path is in the staged set.
 *
 * The HEAD-date cutoff is what keeps hand-written work honest. Once the agent's
 * edit is committed, HEAD advances past that entry, so a later hand-edit of the
 * same file reports `human` rather than inheriting the agent's earlier touch.
 * Discarded agent edits linger only until the next commit of anything.
 */
function writesSinceHead(writes: AgentWrite[], headCommitDate: string | undefined, staged: Set<string>): AgentWrite[] {
  const cutoff = headCommitDate ? new Date(headCommitDate).getTime() : NaN

  return writes.filter(w => {
    if (Number.isFinite(cutoff)) {
      const at = new Date(w.at).getTime()
      if (!Number.isFinite(at) || at <= cutoff) return false
    }
    return intersects([w.path], staged)
  })
}

/** Gate results recorded after HEAD, as `name → pass|fail|<number>`. */
function gatesSinceHead(state: AaidState, headCommitDate?: string): Record<string, string> {
  const gates = state.sdlc?.gates
  if (!gates) return {}

  const cutoff = headCommitDate ? new Date(headCommitDate).getTime() : NaN
  const out: Record<string, string> = {}

  for (const [name, result] of Object.entries(gates.results ?? {})) {
    if (Number.isFinite(cutoff)) {
      const ran = new Date(gates.lastRun?.[name] ?? result.timestamp).getTime()
      if (!Number.isFinite(ran) || ran <= cutoff) continue
    }
    // Coverage-style gates carry a number worth keeping; everything else is binary.
    const metric = (result as { coverage?: number }).coverage
    out[name] = typeof metric === 'number' ? String(Math.round(metric)) : (result.passed ? 'pass' : 'fail')
  }
  return out
}

export function detectAttribution(input: DetectInput): Attribution {
  const { state, stagedPaths, headCommitDate, version, declaredLevel } = input

  const staged = new Set(stagedPaths.map(normalise))

  // Chat-mode evidence is independent of state.json, so it is resolved first and
  // still counts when state is missing or unreadable.
  const chat = writesSinceHead(input.agentWrites ?? [], headCommitDate, staged)
  const chatSources = [...new Set(chat.map(w => w.source))].sort()
  const chatFiles = [...new Set(chat.map(w => w.path))].sort()

  if (!state) {
    if (declaredLevel) {
      return { level: declaredLevel, agents: [], gates: {}, version }
    }
    if (chat.length > 0) {
      return { level: 'agent-assisted', agents: [], gates: {}, version, chatSources, chatFiles }
    }
    return { level: 'human', agents: [], gates: {}, version }
  }

  const recent = entriesSinceHead(state, headCommitDate)
  const gates = gatesSinceHead(state, headCommitDate)

  // An agent authored part of this commit when its recorded output files are
  // among the staged ones. Entries predating `filesTouched` fall back to the
  // time window alone, which is weaker — it cannot tell an unrelated agent run
  // from one that produced these files.
  const authoring = recent.filter(e => {
    const touched = e.filesTouched ?? []
    return touched.length > 0 ? intersects(touched, staged) : true
  })

  const storyId = recent.find(e => e.storyId)?.storyId

  if (declaredLevel) {
    return {
      level: declaredLevel,
      agents: declaredLevel === 'human' ? [] : agentsFrom(authoring),
      storyId,
      gates,
      version,
      // Kept even under an explicit level: the evidence existed, and suppressing
      // it would hide why aaid would have chosen differently.
      ...(chat.length > 0 ? { chatSources, chatFiles } : {}),
    }
  }

  // Precedence is most-to-least AI involvement, matching LEVEL_PRECEDENCE. An
  // aaid agent run outranks a chat write: it is the stronger claim, and it is the
  // one that ran under gates.
  if (authoring.length > 0) {
    return { level: 'agent-authored', agents: agentsFrom(authoring), storyId, gates, version }
  }

  if (chat.length > 0) {
    return { level: 'agent-assisted', agents: [], storyId, gates, version, chatSources, chatFiles }
  }

  if (Object.keys(gates).length > 0) {
    return { level: 'agent-reviewed', agents: [], storyId, gates, version }
  }

  return { level: 'human', agents: [], storyId, gates, version }
}

// ---------------------------------------------------------------------------
// Trailers
// ---------------------------------------------------------------------------

export interface TrailerOptions {
  /**
   * Emit Co-Authored-By so the host UI shows agent involvement. The human stays
   * the commit author — blame and accountability remain with a person.
   */
  coauthor?: boolean
  /** Domain for the synthetic co-author address. */
  coauthorDomain?: string
}

export function buildTrailers(attr: Attribution, opts: TrailerOptions = {}): string[] {
  const lines: string[] = [`${TRAILER_KEYS.level}: ${attr.level}`]

  if (attr.agents.length > 0) {
    lines.push(`${TRAILER_KEYS.agents}: ${attr.agents.join(',')}`)
  }
  if (attr.storyId) {
    lines.push(`${TRAILER_KEYS.story}: ${attr.storyId}`)
  }

  const gateEntries = Object.entries(attr.gates)
  if (gateEntries.length > 0) {
    const rendered = gateEntries
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, value]) => `${name}=${value}`)
      .join(',')
    lines.push(`${TRAILER_KEYS.gates}: ${rendered}`)
  }

  lines.push(`${TRAILER_KEYS.version}: ${attr.version}`)

  // Only authored work gets a co-author; nothing was authored at the other levels.
  if (opts.coauthor !== false && attr.level === 'agent-authored' && attr.agents.length > 0) {
    const domain = opts.coauthorDomain ?? 'aaid.dev'
    for (const agent of attr.agents) {
      lines.push(`${TRAILER_KEYS.coauthor}: AAID ${agent} agent <aaid+${agent}@${domain}>`)
    }
  }

  return lines
}

/** True when the message already carries our attribution. */
export function hasAttribution(message: string): boolean {
  return new RegExp(`^${TRAILER_KEYS.level}:`, 'im').test(message)
}

/**
 * Appends trailers to a commit message.
 *
 * Insertion point matters. A prepare-commit-msg buffer can hold git's comment
 * block and, under `commit.verbose`, a full diff after a scissors line — so
 * appending at the end would bury the trailers inside the diff where git never
 * parses them. Trailers go after the last real message line instead.
 *
 * Idempotent: re-running (amend, a second hook invocation) will not duplicate.
 */
export function appendTrailers(message: string, trailers: string[]): string {
  if (trailers.length === 0) return message
  if (hasAttribution(message)) return message

  const lines = message.split('\n')

  // Under `commit.verbose` git appends a scissors line followed by a raw diff. The
  // diff is neither blank nor commented, so scanning the whole buffer for the last
  // real line would land inside it — where git never looks for trailers. Everything
  // from the scissors line onward is off limits.
  let limit = lines.length
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*\S?\s*-{2,}\s*>8\s*-{2,}/.test(lines[i])) {
      limit = i
      break
    }
  }

  let lastContent = -1
  for (let i = 0; i < limit; i++) {
    const line = lines[i]
    if (line.trim() === '' || line.startsWith('#')) continue
    lastContent = i
  }

  // Nothing but comments — an aborted commit. Leave it alone so git still aborts.
  if (lastContent === -1) return message

  const head = lines.slice(0, lastContent + 1)
  const tail = lines.slice(lastContent + 1)

  // A trailer block must be separated from the body by exactly one blank line.
  const needsBlank = head.length > 0 && head[head.length - 1].trim() !== ''
  const block = needsBlank ? ['', ...trailers] : [...trailers]

  return [...head, ...block, ...tail].join('\n')
}

/** Parses a level out of a raw trailer value, tolerating case and whitespace. */
export function parseLevel(value: string): AssistanceLevel | undefined {
  const v = value.trim().toLowerCase()
  return isAssistanceLevel(v) ? v : undefined
}
