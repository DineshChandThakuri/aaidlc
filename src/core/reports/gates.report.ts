import type { AaidState } from '../state-coordinator.js'

/**
 * Gate health and bypass audit, derived from `.aaid/state.json`.
 *
 * Bypasses are already recorded (`gate_bypasses[]`) with who/why/when and nothing
 * has ever surfaced them. For a consultancy this is the compliance artifact
 * clients ask for: proof that quality gates ran, and an explicit record of the
 * occasions they were skipped.
 */

export interface GateRow {
  gate: string
  passed: boolean
  lastRun?: string
  detail?: string
}

export interface BypassRow {
  gate: string
  reason: string
  bypassedAt: string
  expiresAt?: string
  active: boolean
}

export interface GatesReport {
  rows: GateRow[]
  bypasses: BypassRow[]
  activeBypasses: number
  passing: number
  failing: number
  /** Phases recorded in history, newest first — context for how much has run. */
  phasesRun: number
}

export function buildGatesReport(state: AaidState | null): GatesReport {
  if (!state) {
    return { rows: [], bypasses: [], activeBypasses: 0, passing: 0, failing: 0, phasesRun: 0 }
  }

  const results = state.sdlc?.gates?.results ?? {}
  const lastRun = state.sdlc?.gates?.lastRun ?? {}

  const rows: GateRow[] = Object.entries(results)
    .map(([gate, result]) => ({
      gate,
      passed: result.passed,
      lastRun: lastRun[gate] ?? result.timestamp,
      detail: summariseGate(result),
    }))
    .sort((a, b) => a.gate.localeCompare(b.gate))

  const now = Date.now()
  const bypasses: BypassRow[] = (state.gate_bypasses ?? [])
    .map(b => ({
      gate: b.gate,
      reason: b.reason,
      bypassedAt: b.bypassedAt,
      expiresAt: b.expiresAt,
      active: !b.expiresAt || new Date(b.expiresAt).getTime() > now,
    }))
    .sort((a, b) => b.bypassedAt.localeCompare(a.bypassedAt))

  return {
    rows,
    bypasses,
    activeBypasses: bypasses.filter(b => b.active).length,
    passing: rows.filter(r => r.passed).length,
    failing: rows.filter(r => !r.passed).length,
    phasesRun: state.sdlc?.history?.length ?? 0,
  }
}

/** Pulls whatever numeric detail a gate result carries, without assuming a shape. */
function summariseGate(result: unknown): string | undefined {
  if (typeof result !== 'object' || result === null) return undefined
  const r = result as Record<string, unknown>

  if (typeof r.coverage === 'number') return `coverage ${Math.round(r.coverage)}%`
  if (Array.isArray(r.violations)) return `${r.violations.length} violation(s)`
  if (typeof r.message === 'string' && r.message.trim()) return r.message.trim().slice(0, 80)
  return undefined
}

export function renderGatesMarkdown(report: GatesReport, projectName: string): string {
  const lines: string[] = [
    `# Gate health — ${projectName}`,
    ``,
    `**Gates recorded:** ${report.rows.length} (${report.passing} passing, ${report.failing} failing)  `,
    `**Phases run:** ${report.phasesRun}  `,
    `**Active bypasses:** ${report.activeBypasses}`,
    ``,
  ]

  if (report.rows.length === 0) {
    lines.push(
      `No gate results recorded yet. Gates populate this as they run — via the`,
      `pre-commit hook, \`aaid gate run <name>\`, or an agent phase.`,
      ``
    )
    return lines.join('\n')
  }

  lines.push(`## Latest result per gate`, ``, `| Gate | Result | Last run | Detail |`, `|---|---|---|---|`)
  for (const r of report.rows) {
    lines.push(
      `| \`${r.gate}\` | ${r.passed ? 'pass' : '**fail**'} | ${r.lastRun?.slice(0, 16).replace('T', ' ') ?? '—'} | ${r.detail ?? '—'} |`
    )
  }
  lines.push(``)

  lines.push(`## Bypasses`, ``)
  if (report.bypasses.length === 0) {
    lines.push(`None recorded. Every gate result above was earned rather than skipped.`, ``)
  } else {
    lines.push(`| Gate | Status | When | Expires | Reason |`, `|---|---|---|---|---|`)
    for (const b of report.bypasses) {
      lines.push(
        `| \`${b.gate}\` | ${b.active ? '**active**' : 'expired'} | ${b.bypassedAt.slice(0, 10)} | ` +
        `${b.expiresAt?.slice(0, 10) ?? 'never'} | ${b.reason} |`
      )
    }
    lines.push(``)
    if (report.activeBypasses > 0) {
      lines.push(
        `> ${report.activeBypasses} bypass(es) are still in force, so the corresponding gate is ` +
        `not currently being enforced. Clear one by letting it expire or removing it from ` +
        `\`.aaid/state.json\`.`,
        ``
      )
    }
  }

  return lines.join('\n')
}
