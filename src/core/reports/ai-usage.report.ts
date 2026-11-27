import { createHash } from 'node:crypto'
import * as git from '../git.js'
import { describeSources, type RepoSource } from './sources.js'
import { parseLevel } from '../attribution.js'
import { ASSISTANCE_LEVELS, LEVEL_DESCRIPTIONS } from '../../types/attribution.types.js'
import type { AssistanceLevel } from '../../types/attribution.types.js'

/**
 * AI-assistance usage, derived entirely from commit trailers via `git log`.
 *
 * No model call, no API token, no network — so it runs in CI, over every repo in
 * an organisation, and produces identical output for identical input.
 */

export type GroupBy = 'level' | 'author' | 'month' | 'story' | 'service'
export type ContributorIdentity = 'aggregate' | 'pseudonymous' | 'named'

export interface AiUsageOptions {
  since?: string
  until?: string
  groupBy?: GroupBy
  /** From `reports.contributor_identity`. Governs author naming. */
  identity?: ContributorIdentity
  /**
   * Repositories to read. Omitted means the single repo at `cwd`, which is the
   * only shape that existed before 2.2.0 and stays the default.
   */
  sources?: RepoSource[]
}

export interface LevelStats {
  key: string
  commits: number
  insertions: number
  deletions: number
  /** Commits carrying at least one gate result. */
  gated: number
  /** Commits whose every recorded gate passed. */
  gatePassed: number
  /**
   * Commits at any level other than `human` — i.e. AI was involved.
   *
   * Redundant in the `level` view, where the level *is* the row. It carries the
   * whole point of every other view: grouping by author, month or story collapses
   * the level dimension into the key, and without this the report named for AI
   * assistance stops reporting any.
   */
  assisted: number
}

export interface AiUsageReport {
  since?: string
  until?: string
  groupBy: GroupBy
  identity: ContributorIdentity
  totalCommits: number
  /** Commits with no AAID-Level trailer — made before instrumentation, or outside aaid. */
  unattributed: number
  byLevel: Record<AssistanceLevel, LevelStats>
  groups: LevelStats[]
  /** Share of attributed commits that were assisted in any way, 0–1. */
  assistedShare: number
  /**
   * Which repositories the figures came from. Set only when more than one was
   * read: a single-repo report needs no provenance line, but a number spanning
   * several services is unreadable without knowing which.
   */
  coverage?: string
}

function emptyStats(key: string): LevelStats {
  return { key, commits: 0, insertions: 0, deletions: 0, gated: 0, gatePassed: 0, assisted: 0 }
}

/** Parses "code-standards=pass,test-coverage=87" into pass/fail knowledge. */
function gateOutcome(raw: string): { present: boolean; allPassed: boolean } {
  if (!raw.trim()) return { present: false, allPassed: false }

  const entries = raw.split(',').map(e => e.trim()).filter(Boolean)
  if (entries.length === 0) return { present: false, allPassed: false }

  let allPassed = true
  for (const entry of entries) {
    const value = entry.split('=')[1]?.trim().toLowerCase()
    // Numeric values are coverage-style metrics, not verdicts — not a failure.
    if (value === 'fail') allPassed = false
  }
  return { present: true, allPassed }
}

/**
 * Stable pseudonym for an author. Gives the distribution shape — whether adoption
 * is concentrated in two people or spread across twelve — without naming anyone.
 */
function pseudonym(email: string): string {
  const digest = createHash('sha256').update(email.toLowerCase()).digest('hex')
  return `contributor-${digest.slice(0, 6)}`
}

/** A commit plus the service whose repository it came from. */
type TaggedCommit = git.RawCommit & { service: string | null }

/**
 * Reads every source in order and tags each commit with its service.
 *
 * Commits are not merged or de-duplicated: separate repositories have separate
 * histories, and an identical SHA across two of them would be a coincidence, not
 * the same work.
 */
function collectCommits(
  cwd: string,
  opts: AiUsageOptions
): TaggedCommit[] {
  const sources = opts.sources ?? [{ name: null, dir: cwd }]
  const out: TaggedCommit[] = []
  for (const source of sources) {
    for (const commit of git.logCommits(source.dir, { since: opts.since, until: opts.until })) {
      out.push({ ...commit, service: source.name })
    }
  }
  return out
}

function groupKey(
  commit: TaggedCommit,
  groupBy: GroupBy,
  identity: ContributorIdentity
): string {
  switch (groupBy) {
    case 'service':
      // A single-repo project has no service to name; saying so beats an empty cell.
      return commit.service ?? '(this repository)'
    case 'author':
      if (identity === 'named') return commit.authorName || commit.authorEmail || 'unknown'
      if (identity === 'pseudonymous') return pseudonym(commit.authorEmail || commit.authorName)
      // 'aggregate' must not split by person at all; caller rejects this combination.
      return 'all contributors'
    case 'month':
      return commit.date.slice(0, 7)
    case 'story':
      return commit.story || '(no story)'
    default:
      return parseLevel(commit.level) ?? 'unattributed'
  }
}

export function buildAiUsageReport(
  cwd: string,
  opts: AiUsageOptions = {}
): AiUsageReport {
  const groupBy = opts.groupBy ?? 'level'
  const identity = opts.identity ?? 'aggregate'

  const commits = collectCommits(cwd, opts)

  const byLevel = Object.fromEntries(
    ASSISTANCE_LEVELS.map(l => [l, emptyStats(l)])
  ) as Record<AssistanceLevel, LevelStats>

  const groups = new Map<string, LevelStats>()
  let unattributed = 0

  for (const commit of commits) {
    const level = parseLevel(commit.level)
    if (!level) unattributed++

    const gate = gateOutcome(commit.gates)

    // Unattributed commits are not assisted — absence of a trailer is not
    // evidence of a human, and counting it as one would overstate hand-written
    // work exactly as counting it as AI would overstate the other way.
    const isAssisted = level !== undefined && level !== 'human'

    if (level) {
      const stats = byLevel[level]
      stats.commits++
      stats.insertions += commit.insertions
      stats.deletions += commit.deletions
      if (isAssisted) stats.assisted++
      if (gate.present) {
        stats.gated++
        if (gate.allPassed) stats.gatePassed++
      }
    }

    const key = groupKey(commit, groupBy, identity)
    const group = groups.get(key) ?? emptyStats(key)
    group.commits++
    group.insertions += commit.insertions
    group.deletions += commit.deletions
    if (isAssisted) group.assisted++
    if (gate.present) {
      group.gated++
      if (gate.allPassed) group.gatePassed++
    }
    groups.set(key, group)
  }

  const attributed = commits.length - unattributed
  const assisted = ASSISTANCE_LEVELS
    .filter(l => l !== 'human')
    .reduce((sum, l) => sum + byLevel[l].commits, 0)

  // Sort by volume for group views; keep the canonical order for the level view.
  const ordered = groupBy === 'level'
    ? [...ASSISTANCE_LEVELS.map(l => byLevel[l]), ...(unattributed > 0
        ? [{ ...emptyStats('unattributed'), commits: unattributed }]
        : [])]
    : [...groups.values()].sort((a, b) => b.commits - a.commits)

  return {
    since: opts.since,
    until: opts.until,
    groupBy,
    identity,
    totalCommits: commits.length,
    unattributed,
    byLevel,
    groups: ordered.filter(g => g.commits > 0),
    assistedShare: attributed > 0 ? assisted / attributed : 0,
    ...(opts.sources && opts.sources.length > 1
      ? { coverage: describeSources(opts.sources) }
      : {}),
  }
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

function pct(n: number): string {
  return `${Math.round(n * 100)}%`
}

function gateColumn(stats: LevelStats): string {
  if (stats.gated === 0) return '—'
  return pct(stats.gatePassed / stats.gated)
}

/**
 * Share of this group's commits that were AI-assisted, with the count alongside.
 *
 * The denominator is every commit in the group, including unattributed ones, so
 * the figure reads low on a repository with history predating instrumentation.
 * That is the honest reading — the alternative silently narrows the denominator
 * and reports a share of a sample rather than of the work.
 */
function assistedColumn(stats: LevelStats): string {
  if (stats.commits === 0) return '—'
  return `${pct(stats.assisted / stats.commits)} (${stats.assisted}/${stats.commits})`
}

/** Markdown for `aaid_artifacts/reports/`. */
export function renderAiUsageMarkdown(report: AiUsageReport, projectName: string): string {
  const scope = report.since
    ? `${report.since}${report.until ? ` → ${report.until}` : ' → now'}`
    : 'all history'

  const lines: string[] = [
    `# AI assistance — ${projectName}`,
    ``,
    `**Window:** ${scope}  `,
    `**Grouped by:** ${report.groupBy}  `,
    `**Commits analysed:** ${report.totalCommits}`,
    ...(report.coverage ? [`**Covers:** ${report.coverage}`] : []),
    ``,
  ]

  if (report.totalCommits === 0) {
    lines.push(
      `No commits in this window.`,
      ``,
      `If this is unexpected, widen the window with \`--since\`.`,
      ``
    )
    return lines.join('\n')
  }

  lines.push(
    // The AI-assisted column is meaningful only when the grouping is something
    // other than the level itself; in the level view it would restate the row.
    report.groupBy === 'level'
      ? `| Level | Commits | Insertions | Deletions | Gate pass |`
      : `| Group | Commits | Insertions | Deletions | AI-assisted | Gate pass |`,
    report.groupBy === 'level' ? `|---|--:|--:|--:|--:|` : `|---|--:|--:|--:|--:|--:|`
  )
  for (const g of report.groups) {
    const head = `| \`${g.key}\` | ${g.commits} | ${g.insertions.toLocaleString()} | ${g.deletions.toLocaleString()} |`
    lines.push(
      report.groupBy === 'level'
        ? `${head} ${gateColumn(g)} |`
        : `${head} ${assistedColumn(g)} | ${gateColumn(g)} |`
    )
  }

  const attributed = report.totalCommits - report.unattributed
  lines.push(
    ``,
    `**${pct(report.assistedShare)}** of attributed commits had agent authorship or assistance ` +
    `(${attributed} of ${report.totalCommits} commits carry attribution).`,
    ``
  )

  if (report.unattributed > 0) {
    lines.push(
      `> ${report.unattributed} commit(s) carry no \`AAID-Level\` trailer — made before ` +
      `attribution was installed, or with the hook bypassed. They are excluded from the ` +
      `percentage above rather than counted as human.`,
      ``
    )
  }

  if (report.groupBy === 'level') {
    lines.push(`## What the levels mean`, ``)
    for (const level of ASSISTANCE_LEVELS) {
      lines.push(`- \`${level}\` — ${LEVEL_DESCRIPTIONS[level]}`)
    }
    lines.push(``)
  }

  lines.push(
    `---`,
    ``,
    `Gate-pass is the share of that group's commits whose recorded gate results all passed; ` +
    `commits with no recorded gates show \`—\`. Attribution is self-reported by aaid and is ` +
    `suitable for engineering metrics, not for audit or billing.`,
    ``
  )

  if (report.groupBy === 'author' && report.identity === 'pseudonymous') {
    lines.push(
      `Contributors are pseudonymised. Identifiers are stable within this report but ` +
      `carry no personal data.`,
      ``
    )
  }

  return lines.join('\n')
}

export function renderAiUsageCsv(report: AiUsageReport): string {
  const rows = [['group', 'commits', 'insertions', 'deletions', 'assisted_commits', 'gated_commits', 'gate_passed']]
  for (const g of report.groups) {
    rows.push([g.key, String(g.commits), String(g.insertions), String(g.deletions), String(g.assisted), String(g.gated), String(g.gatePassed)])
  }
  return rows.map(r => r.map(cell => /[",\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell).join(',')).join('\n') + '\n'
}
