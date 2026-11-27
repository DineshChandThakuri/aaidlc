import type { AaidState } from '../state-coordinator.js'
import { buildSprintReport, buildBacklogReport, buildVelocityReport, buildFlowReport } from './tracking.reports.js'
import { buildGatesReport } from './gates.report.js'
import { buildAiUsageReport } from './ai-usage.report.js'
import type { RepoSource } from './sources.js'
import { ASSISTANCE_LEVELS } from '../../types/attribution.types.js'

/**
 * One-page status summary — the report to take into a steering meeting.
 *
 * Composes the other reports rather than recomputing anything, so a number here
 * can never disagree with the detailed report it came from.
 */

export interface ExecReport {
  projectName: string
  generatedFor?: string
  scope: { epics: number; stories: number; points: number; done: number }
  sprint: { id: string; goal: string; endDate: string; pointsDone: number; pointsTotal: number } | null
  velocity: { average: number | null; meaningful: boolean; sprints: number }
  flow: { median: number | null; p85: number | null }
  gates: { passing: number; failing: number; activeBypasses: number }
  /**
   * `available: false` means the figures could not be derived at all — not that
   * they came out as zero. A steering summary that silently omits its AI section
   * reads as "no AI was used", which is a different and much worse claim than
   * "this could not be measured from here".
   */
  ai: { assistedShare: number; attributed: number; total: number; available: boolean }
  risks: string[]
}

export function buildExecReport(
  state: AaidState | null,
  cwd: string,
  opts: { projectName: string; since?: string; isRepo: boolean; sources?: RepoSource[] }
): ExecReport {
  const backlog = buildBacklogReport(state)
  const sprint = buildSprintReport(state)
  const velocity = buildVelocityReport(state)
  const flow = buildFlowReport(state)
  const gates = buildGatesReport(state)

  const usage = opts.isRepo
    ? buildAiUsageReport(cwd, { since: opts.since, sources: opts.sources })
    : null

  const doneStories = (state?.tracking?.stories ?? []).filter(s => s.status === 'done').length

  // Risks are stated only where the data actually supports them. An invented risk
  // register is worse than a short one.
  const risks: string[] = []

  if (gates.activeBypasses > 0) {
    risks.push(
      `${gates.activeBypasses} quality gate bypass(es) are in force, so those gates are not ` +
      `being enforced.`
    )
  }
  if (gates.failing > 0) {
    risks.push(`${gates.failing} gate(s) are currently failing.`)
  }
  if (sprint.blocked.length > 0) {
    risks.push(
      `${sprint.blocked.length} story/stories blocked in the active sprint: ` +
      sprint.blocked.map(s => s.id).join(', ') + '.'
    )
  }
  if (sprint.sprint && sprint.daysRemaining !== null && sprint.daysRemaining < 0) {
    risks.push(`Sprint ${sprint.sprint.id} is ${Math.abs(sprint.daysRemaining)} day(s) past its end date.`)
  }
  if (backlog.unestimated.length > 0) {
    risks.push(
      `${backlog.unestimated.length} open story/stories carry no estimate, so scope and ` +
      `velocity figures understate the real remaining work.`
    )
  }
  if (usage && usage.unattributed > 0) {
    risks.push(
      `${usage.unattributed} commit(s) carry no AI attribution, so the assistance share ` +
      `covers only ${usage.totalCommits - usage.unattributed} of ${usage.totalCommits} commits.`
    )
  }
  // Deliberately NOT a risk entry. Risks are things wrong with the project;
  // an unmeasurable figure is a caveat about this report. The AI section states
  // it under its own heading, which is prominent enough without blurring what
  // "Risks" means — and keeps a clean project's risk list genuinely empty.

  return {
    projectName: opts.projectName,
    scope: {
      epics: backlog.epics.length,
      stories: backlog.totalStories,
      points: backlog.totalPoints,
      done: doneStories,
    },
    sprint: sprint.sprint
      ? {
          id: sprint.sprint.id,
          goal: sprint.sprint.goal,
          endDate: sprint.sprint.endDate,
          pointsDone: sprint.pointsDone,
          pointsTotal: sprint.pointsTotal,
        }
      : null,
    velocity: {
      average: velocity.average,
      meaningful: velocity.meaningful,
      sprints: velocity.sprints.length,
    },
    flow: { median: flow.median, p85: flow.p85 },
    gates: {
      passing: gates.passing,
      failing: gates.failing,
      activeBypasses: gates.activeBypasses,
    },
    ai: usage
      ? {
          assistedShare: usage.assistedShare,
          attributed: usage.totalCommits - usage.unattributed,
          total: usage.totalCommits,
          available: true,
        }
      : { assistedShare: 0, attributed: 0, total: 0, available: false },
    risks,
  }
}

export function renderExecMarkdown(report: ExecReport, opts: { since?: string } = {}): string {
  const r = report
  const scopePct = r.scope.stories > 0 ? Math.round((r.scope.done / r.scope.stories) * 100) : 0

  const lines = [
    `# ${r.projectName} — status summary`,
    '',
    `Window: ${opts.since ?? 'project to date'}`,
    '',
    '## Delivery',
    '',
    '| | |',
    '|---|---|',
    `| **Scope** | ${r.scope.stories} stories across ${r.scope.epics} epic(s), ${r.scope.points} points |`,
    `| **Completed** | ${r.scope.done} of ${r.scope.stories} stories (${scopePct}%) |`,
  ]

  if (r.sprint) {
    const pct = r.sprint.pointsTotal > 0
      ? Math.round((r.sprint.pointsDone / r.sprint.pointsTotal) * 100)
      : 0
    lines.push(
      `| **Current sprint** | \`${r.sprint.id}\` — ${r.sprint.pointsDone}/${r.sprint.pointsTotal} points (${pct}%), ends ${r.sprint.endDate || '—'} |`
    )
    if (r.sprint.goal) lines.push(`| **Sprint goal** | ${r.sprint.goal} |`)
  } else {
    lines.push('| **Current sprint** | none active |')
  }

  if (r.velocity.average !== null) {
    lines.push(
      `| **Velocity** | ${r.velocity.average} points/sprint` +
      `${r.velocity.meaningful ? '' : ` — provisional, only ${r.velocity.sprints} sprint(s)`} |`
    )
  }
  if (r.flow.p85 !== null) {
    lines.push(`| **Cycle time** | median ${r.flow.median}d, 85th percentile ${r.flow.p85}d |`)
  }

  lines.push(
    '',
    '## Quality',
    '',
    '| | |',
    '|---|---|',
    `| **Gates** | ${r.gates.passing} passing, ${r.gates.failing} failing |`,
    `| **Bypasses** | ${r.gates.activeBypasses === 0 ? 'none active' : `**${r.gates.activeBypasses} active**`} |`,
    ''
  )

  // Always emit the section. Dropping it when the figures are missing is what
  // turns "not measurable from here" into an implied "no AI was used" — and this
  // is the page that goes into a steering meeting.
  lines.push('## AI assistance', '')

  if (!r.ai.available) {
    lines.push(
      '**Not measured.** AI-assistance figures are derived from commit trailers, and no git ' +
      'repository was found at this location — so this section reflects no data rather than no AI use.',
      '',
      'In a polyrepo workspace the workspace root has no repository of its own. Run the report from ' +
      'inside a service, where its commit history lives:',
      '',
      '```',
      'cd <service> && aaid report exec',
      '```',
      ''
    )
  } else if (r.ai.total === 0) {
    lines.push(
      `No commits in this window, so there is nothing to attribute.`,
      ''
    )
  } else {
    lines.push(
      `${Math.round(r.ai.assistedShare * 100)}% of attributed commits were agent-authored or ` +
      `assisted (${r.ai.attributed} of ${r.ai.total} commits carry attribution).`,
      '',
      `Levels recorded: ${ASSISTANCE_LEVELS.map(l => `\`${l}\``).join(', ')}. ` +
      `See \`aaid report ai-usage\` for the per-level breakdown and gate-pass correlation.`,
      ''
    )
  }

  lines.push('## Risks', '')
  if (r.risks.length === 0) {
    lines.push('None identified from the recorded data.', '')
  } else {
    lines.push(...r.risks.map(x => `- ${x}`), '')
  }

  lines.push(
    '---',
    '',
    'Generated by aaid from `.aaid/state.json` and git history. Figures are as recorded. ' +
    'AI-assistance attribution is self-reported and suitable for engineering metrics rather than assurance.',
    ''
  )

  return lines.join('\n')
}
