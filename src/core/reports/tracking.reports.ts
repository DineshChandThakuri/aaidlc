import type { AaidState } from '../state-coordinator.js'
import type { Epic, Story, Sprint, ItemStatus } from '../../types/artifact.types.js'

/**
 * Sprint, backlog, velocity and flow reports, all derived from `tracking` in
 * `.aaid/state.json`. Mechanical projections — no model call, no API key.
 */

const DONE: ItemStatus = 'done'
const STATUS_ORDER: ItemStatus[] = ['done', 'in-review', 'in-progress', 'blocked', 'backlog', 'deferred']

function points(stories: Story[]): number {
  return stories.reduce((sum, s) => sum + (s.storyPoints ?? 0), 0)
}

function countByStatus(stories: Story[]): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const s of stories) counts[s.status] = (counts[s.status] ?? 0) + 1
  return counts
}

function statusTable(counts: Record<string, number>): string[] {
  const rows = STATUS_ORDER.filter(s => counts[s]).map(s => `| ${s} | ${counts[s]} |`)
  return rows.length > 0 ? ['| Status | Stories |', '|---|--:|', ...rows] : []
}

function daysBetween(from: string, to: string): number | null {
  const a = new Date(from).getTime()
  const b = new Date(to).getTime()
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null
  return Math.round((b - a) / 86_400_000)
}

// ---------------------------------------------------------------------------
// Sprint
// ---------------------------------------------------------------------------

export interface SprintReport {
  sprint: Sprint | null
  stories: Story[]
  counts: Record<string, number>
  pointsTotal: number
  pointsDone: number
  blocked: Story[]
  daysRemaining: number | null
  /** Sprints available to report on, when the requested one was not found. */
  available: string[]
}

export function buildSprintReport(state: AaidState | null, sprintId?: string): SprintReport {
  const tracking = state?.tracking
  const sprints = tracking?.sprints ?? []
  const allStories = tracking?.stories ?? []

  const target = sprintId
    ? sprints.find(s => s.id === sprintId)
    : sprints.find(s => s.id === tracking?.currentSprintId) ?? sprints.find(s => s.status === 'active')

  if (!target) {
    return {
      sprint: null, stories: [], counts: {}, pointsTotal: 0, pointsDone: 0,
      blocked: [], daysRemaining: null, available: sprints.map(s => s.id),
    }
  }

  const stories = allStories.filter(
    s => target.committedStoryIds.includes(s.id) || s.sprintId === target.id
  )
  const done = stories.filter(s => s.status === DONE)

  return {
    sprint: target,
    stories,
    counts: countByStatus(stories),
    pointsTotal: points(stories),
    pointsDone: points(done),
    blocked: stories.filter(s => s.status === 'blocked'),
    daysRemaining: target.endDate ? daysBetween(new Date().toISOString(), target.endDate) : null,
    available: sprints.map(s => s.id),
  }
}

export function renderSprintMarkdown(report: SprintReport, projectName: string): string {
  if (!report.sprint) {
    const lines = [`# Sprint report — ${projectName}`, '', 'No active sprint.', '']
    if (report.available.length > 0) {
      lines.push(
        `Sprints on record: ${report.available.map(id => `\`${id}\``).join(', ')}.`,
        '',
        'Report on one with `aaid report sprint --sprint <id>`.',
        ''
      )
    } else {
      lines.push('Plan one with `aaid sprint plan` (CLI) or `/aaid-sprint-plan` (chat).', '')
    }
    return lines.join('\n')
  }

  const s = report.sprint
  const pct = report.pointsTotal > 0 ? Math.round((report.pointsDone / report.pointsTotal) * 100) : 0

  const lines = [
    `# Sprint report — ${projectName}`,
    '',
    `**Sprint ${s.number}** — ${s.id}  `,
    `**Goal:** ${s.goal || '—'}  `,
    `**Window:** ${s.startDate || '—'} → ${s.endDate || '—'}  `,
    `**Status:** ${s.status}`,
  ]

  if (report.daysRemaining !== null && s.status === 'active') {
    lines.push(
      report.daysRemaining >= 0
        ? `**Days remaining:** ${report.daysRemaining}`
        : `**Overdue by:** ${Math.abs(report.daysRemaining)} day(s)`
    )
  }

  lines.push(
    '',
    `**Progress:** ${report.pointsDone} of ${report.pointsTotal} points (${pct}%) · ` +
    `${report.stories.filter(x => x.status === DONE).length} of ${report.stories.length} stories`,
    ''
  )

  const table = statusTable(report.counts)
  if (table.length > 0) lines.push(...table, '')

  if (report.stories.length > 0) {
    lines.push('## Stories', '', '| ID | Title | Status | Points |', '|---|---|---|--:|')
    const ordered = [...report.stories].sort(
      (a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status)
    )
    for (const story of ordered) {
      lines.push(`| \`${story.id}\` | ${story.title} | ${story.status} | ${story.storyPoints ?? '—'} |`)
    }
    lines.push('')
  }

  if (report.blocked.length > 0) {
    lines.push('## Blocked', '')
    for (const story of report.blocked) {
      lines.push(`- **${story.id}** — ${story.title}  \n  ${story.blockedReason ?? 'no reason recorded'}`)
    }
    lines.push('')
  }

  return lines.join('\n')
}

// ---------------------------------------------------------------------------
// Backlog
// ---------------------------------------------------------------------------

export interface BacklogReport {
  epics: Array<{ epic: Epic; stories: Story[]; pointsTotal: number; pointsDone: number }>
  orphans: Story[]
  unestimated: Story[]
  counts: Record<string, number>
  totalStories: number
  totalPoints: number
}

export function buildBacklogReport(state: AaidState | null): BacklogReport {
  const tracking = state?.tracking
  const epics = tracking?.epics ?? []
  const stories = tracking?.stories ?? []

  const grouped = epics.map(epic => {
    const owned = stories.filter(s => s.epicId === epic.id || epic.storyIds.includes(s.id))
    return {
      epic,
      stories: owned,
      pointsTotal: points(owned),
      pointsDone: points(owned.filter(s => s.status === DONE)),
    }
  })

  const claimed = new Set(grouped.flatMap(g => g.stories.map(s => s.id)))

  return {
    epics: grouped,
    orphans: stories.filter(s => !claimed.has(s.id)),
    unestimated: stories.filter(s => s.storyPoints === undefined && s.status !== DONE),
    counts: countByStatus(stories),
    totalStories: stories.length,
    totalPoints: points(stories),
  }
}

export function renderBacklogMarkdown(report: BacklogReport, projectName: string): string {
  const lines = [`# Backlog — ${projectName}`, '']

  if (report.totalStories === 0) {
    lines.push(
      'No stories tracked yet.',
      '',
      'Generate a backlog with `aaid run pm --task backlog` (CLI) or `/aaid-backlog` (chat).',
      ''
    )
    return lines.join('\n')
  }

  lines.push(
    `**${report.totalStories} stories** across ${report.epics.length} epic(s) · ` +
    `${report.totalPoints} points total`,
    ''
  )

  const table = statusTable(report.counts)
  if (table.length > 0) lines.push(...table, '')

  for (const group of report.epics) {
    const pct = group.pointsTotal > 0 ? Math.round((group.pointsDone / group.pointsTotal) * 100) : 0
    lines.push(
      `## ${group.epic.id} — ${group.epic.title}`,
      '',
      `${group.stories.length} stor${group.stories.length === 1 ? 'y' : 'ies'} · ` +
      `${group.pointsDone}/${group.pointsTotal} points (${pct}%) · ${group.epic.status}`,
      ''
    )
    if (group.stories.length > 0) {
      lines.push('| ID | Title | Status | Points |', '|---|---|---|--:|')
      for (const story of group.stories) {
        lines.push(`| \`${story.id}\` | ${story.title} | ${story.status} | ${story.storyPoints ?? '—'} |`)
      }
      lines.push('')
    }
  }

  if (report.orphans.length > 0) {
    lines.push(
      '## Not attached to an epic',
      '',
      ...report.orphans.map(s => `- \`${s.id}\` ${s.title} (${s.status})`),
      ''
    )
  }

  if (report.unestimated.length > 0) {
    lines.push(
      '## Unestimated',
      '',
      `${report.unestimated.length} open stor${report.unestimated.length === 1 ? 'y has' : 'ies have'} ` +
      `no point estimate, so they are absent from every points total above and from velocity.`,
      '',
      ...report.unestimated.map(s => `- \`${s.id}\` ${s.title}`),
      ''
    )
  }

  return lines.join('\n')
}

// ---------------------------------------------------------------------------
// Velocity
// ---------------------------------------------------------------------------

/** Below this, velocity is noise rather than a trend. */
export const VELOCITY_MIN_SPRINTS = 3

export interface VelocityReport {
  sprints: Array<{ id: string; number: number; velocity: number; committed: number; endDate: string }>
  average: number | null
  /** Difference between the mean of the last two and the mean of the previous ones. */
  trend: number | null
  meaningful: boolean
}

export function buildVelocityReport(state: AaidState | null): VelocityReport {
  const tracking = state?.tracking
  const stories = tracking?.stories ?? []

  const completed = (tracking?.sprints ?? [])
    .filter(s => s.status === 'completed')
    .sort((a, b) => a.number - b.number)
    .map(sprint => {
      const owned = stories.filter(
        s => sprint.committedStoryIds.includes(s.id) || s.sprintId === sprint.id
      )
      return {
        id: sprint.id,
        number: sprint.number,
        // Prefer the velocity recorded at completion; fall back to summing done points.
        velocity: sprint.velocity ?? points(owned.filter(s => s.status === DONE)),
        committed: points(owned),
        endDate: sprint.endDate,
      }
    })

  if (completed.length === 0) {
    return { sprints: [], average: null, trend: null, meaningful: false }
  }

  const average = completed.reduce((sum, s) => sum + s.velocity, 0) / completed.length

  let trend: number | null = null
  if (completed.length >= 4) {
    const recent = completed.slice(-2)
    const earlier = completed.slice(0, -2)
    const recentMean = recent.reduce((s, x) => s + x.velocity, 0) / recent.length
    const earlierMean = earlier.reduce((s, x) => s + x.velocity, 0) / earlier.length
    trend = Math.round((recentMean - earlierMean) * 10) / 10
  }

  return {
    sprints: completed,
    average: Math.round(average * 10) / 10,
    trend,
    meaningful: completed.length >= VELOCITY_MIN_SPRINTS,
  }
}

export function renderVelocityMarkdown(report: VelocityReport, projectName: string): string {
  const lines = [`# Velocity — ${projectName}`, '']

  if (report.sprints.length === 0) {
    lines.push(
      'No completed sprints yet, so there is no velocity to report.',
      '',
      `Velocity becomes meaningful at ${VELOCITY_MIN_SPRINTS} completed sprints.`,
      ''
    )
    return lines.join('\n')
  }

  lines.push(
    '| Sprint | Ended | Committed | Delivered |',
    '|---|---|--:|--:|',
    ...report.sprints.map(s =>
      `| ${s.number} (\`${s.id}\`) | ${s.endDate || '—'} | ${s.committed} | ${s.velocity} |`
    ),
    '',
    `**Average delivered:** ${report.average} points over ${report.sprints.length} sprint(s)`,
    ''
  )

  if (!report.meaningful) {
    // Rendering a trend line from one or two points invites a decision the data
    // cannot support. Say so instead.
    lines.push(
      `> ${report.sprints.length} completed sprint(s) is not enough to read a trend — ` +
      `velocity becomes meaningful at ${VELOCITY_MIN_SPRINTS}. The figures above are ` +
      `history, not a forecast.`,
      ''
    )
  } else if (report.trend !== null) {
    const direction = report.trend > 0 ? 'up' : report.trend < 0 ? 'down' : 'flat'
    lines.push(
      `**Trend:** ${direction}${report.trend !== 0 ? ` by ${Math.abs(report.trend)} points` : ''} ` +
      `— last two sprints against the earlier ones.`,
      ''
    )
  }

  return lines.join('\n')
}

// ---------------------------------------------------------------------------
// Flow — cycle time
// ---------------------------------------------------------------------------

export interface FlowReport {
  completed: Array<{ id: string; title: string; days: number; points?: number }>
  median: number | null
  average: number | null
  p85: number | null
  inFlight: Array<{ id: string; title: string; ageDays: number; status: ItemStatus }>
}

export function buildFlowReport(state: AaidState | null): FlowReport {
  const stories = state?.tracking?.stories ?? []
  const now = new Date().toISOString()

  const completed = stories
    .filter(s => s.status === DONE && s.completedAt && s.createdAt)
    .map(s => ({
      id: s.id,
      title: s.title,
      days: daysBetween(s.createdAt, s.completedAt as string) ?? 0,
      points: s.storyPoints,
    }))
    .filter(s => s.days >= 0)
    .sort((a, b) => a.days - b.days)

  const inFlight = stories
    .filter(s => ['in-progress', 'in-review', 'blocked'].includes(s.status))
    .map(s => ({
      id: s.id,
      title: s.title,
      ageDays: daysBetween(s.createdAt, now) ?? 0,
      status: s.status,
    }))
    .sort((a, b) => b.ageDays - a.ageDays)

  if (completed.length === 0) {
    return { completed: [], median: null, average: null, p85: null, inFlight }
  }

  const days = completed.map(c => c.days)
  const median = days[Math.floor(days.length / 2)]
  const average = Math.round((days.reduce((a, b) => a + b, 0) / days.length) * 10) / 10
  const p85 = days[Math.min(days.length - 1, Math.ceil(days.length * 0.85) - 1)]

  return { completed, median, average, p85, inFlight }
}

export function renderFlowMarkdown(report: FlowReport, projectName: string): string {
  const lines = [`# Flow — ${projectName}`, '']

  if (report.completed.length === 0) {
    lines.push(
      'No completed stories with both a created and a completed date, so cycle time',
      'cannot be computed yet.',
      ''
    )
  } else {
    lines.push(
      `**Cycle time** across ${report.completed.length} completed stor` +
      `${report.completed.length === 1 ? 'y' : 'ies'}, created → done:`,
      '',
      `| Measure | Days |`,
      `|---|--:|`,
      `| Median | ${report.median} |`,
      `| Average | ${report.average} |`,
      `| 85th percentile | ${report.p85} |`,
      '',
      `The 85th percentile is the honest number for a commitment: it is what ` +
      `${Math.round(0.85 * 100)}% of stories came in under.`,
      ''
    )

    if (report.completed.length < 5) {
      lines.push(
        `> Only ${report.completed.length} completed stor` +
        `${report.completed.length === 1 ? 'y' : 'ies'} — treat these figures as indicative.`,
        ''
      )
    }

    const slowest = [...report.completed].reverse().slice(0, 5)
    lines.push('## Longest cycle times', '', '| ID | Title | Days | Points |', '|---|---|--:|--:|')
    for (const s of slowest) {
      lines.push(`| \`${s.id}\` | ${s.title} | ${s.days} | ${s.points ?? '—'} |`)
    }
    lines.push('')
  }

  if (report.inFlight.length > 0) {
    lines.push(
      '## In flight',
      '',
      'Age is time since the story was created, not since work started.',
      '',
      '| ID | Title | Status | Age (days) |',
      '|---|---|---|--:|'
    )
    for (const s of report.inFlight) {
      lines.push(`| \`${s.id}\` | ${s.title} | ${s.status} | ${s.ageDays} |`)
    }
    lines.push('')
  }

  return lines.join('\n')
}
