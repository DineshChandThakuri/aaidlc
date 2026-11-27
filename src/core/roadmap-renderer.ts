import yaml from 'js-yaml'
import {
  HORIZON_LABELS,
  RoadmapDataSchema,
  type RoadmapData,
  type RoadmapHorizon,
  type RoadmapItem,
  type RoadmapMilestone,
} from '../types/roadmap.types.js'

// ---------------------------------------------------------------------------
// Renders the two roadmap views from one canonical data block:
//   • a Mermaid `gantt` for roadmap.md  (reads in GitHub, VS Code, chat)
//   • a self-contained roadmap.html     (swimlane timeline, offline, prints to PDF)
//
// Both are generated in code rather than asked of the model: a hand-written
// gantt drifts from the tables around it and is easy to get syntactically wrong,
// and the HTML must stay dependency-free — no CDN mermaid, no web fonts.
// ---------------------------------------------------------------------------

export const DATA_MARKER = '<!-- roadmap-data -->'
export const GANTT_PLACEHOLDER = '<!-- roadmap-gantt -->'

const DAY_MS = 86_400_000

// ─── Dates ────────────────────────────────────────────────────────────────────

function toMs(date: string): number {
  return Date.parse(`${date}T00:00:00Z`)
}

function toDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10)
}

function addDays(date: string, days: number): string {
  return toDate(toMs(date) + days * DAY_MS)
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function prettyDate(date: string): string {
  const d = new Date(toMs(date))
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`
}

// ─── Data block ───────────────────────────────────────────────────────────────

interface Fence {
  body: string
  start: number
  end: number
}

/**
 * YAML 1.1 resolves an unquoted `2026-08-03` to a JS Date, and that is exactly how
 * a hand- or model-written data block spells a date. Flatten every Date back to a
 * `YYYY-MM-DD` string so the schema sees one consistent representation whether or
 * not the author quoted the value.
 */
function coerceDates(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  if (Array.isArray(value)) return value.map(coerceDates)
  if (typeof value === 'object' && value !== null) {
    const out: Record<string, unknown> = {}
    for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
      out[key] = coerceDates(inner)
    }
    return out
  }
  return value
}

function loadYaml(body: string): unknown {
  return coerceDates(yaml.load(body))
}

function yamlFences(md: string): Fence[] {
  const fences: Fence[] = []
  const re = /```(?:ya?ml)[^\n]*\n([\s\S]*?)```/g
  let m: RegExpExecArray | null
  while ((m = re.exec(md)) !== null) {
    fences.push({ body: m[1], start: m.index, end: m.index + m[0].length })
  }
  return fences
}

function looksLikeRoadmapData(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    'items' in (value as Record<string, unknown>)
  )
}

export class RoadmapDataError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'RoadmapDataError'
  }
}

/**
 * Pulls the canonical `roadmap-data` YAML block out of a roadmap Markdown
 * document and validates it. Returns normalised data — tracks derived, items
 * sorted and clamped to the roadmap window.
 *
 * @throws {RoadmapDataError} If no data block is present, or one is present but
 *         fails schema validation (the issues are listed so the fix is obvious).
 */
export function extractRoadmapData(md: string): RoadmapData {
  const candidates = yamlFences(md)
  if (candidates.length === 0) {
    throw new RoadmapDataError(
      'No ```yaml roadmap-data block found in the roadmap. ' +
        `The document must contain a ${DATA_MARKER} marker followed by a fenced yaml block.`
    )
  }

  let lastIssues: string | null = null

  for (const fence of candidates) {
    let parsed: unknown
    try {
      parsed = loadYaml(fence.body)
    } catch (err) {
      lastIssues = `YAML did not parse: ${err instanceof Error ? err.message : String(err)}`
      continue
    }
    if (!looksLikeRoadmapData(parsed)) continue

    const result = RoadmapDataSchema.safeParse(parsed)
    if (result.success) return normaliseRoadmap(result.data)

    lastIssues = result.error.issues
      .map(i => `  • ${i.path.join('.') || '(root)'} — ${i.message}`)
      .join('\n')
  }

  throw new RoadmapDataError(
    lastIssues
      ? `The roadmap-data block is invalid:\n${lastIssues}`
      : 'No roadmap-data block found — expected a fenced yaml block containing `items`.'
  )
}

/** Locates the data fence so a generated gantt can be inserted right after it. */
function dataFence(md: string): Fence | null {
  for (const fence of yamlFences(md)) {
    let parsed: unknown
    try {
      parsed = loadYaml(fence.body)
    } catch {
      continue
    }
    if (looksLikeRoadmapData(parsed)) return fence
  }
  return null
}

/**
 * Fills in everything the schema allows to be omitted and makes the data safe to
 * render: track order derived from item order, items sorted by start date, and
 * every date clamped into the roadmap window so no bar escapes the timeline.
 */
export function normaliseRoadmap(data: RoadmapData): RoadmapData {
  const start = data.start
  // A zero- or negative-length window would divide by zero in every position calc.
  const end = toMs(data.end) <= toMs(start) ? addDays(start, 30) : data.end

  const clamp = (date: string): string => {
    const ms = toMs(date)
    if (ms < toMs(start)) return start
    if (ms > toMs(end)) return end
    return date
  }

  const items = data.items
    .map(item => {
      const itemStart = clamp(item.start)
      let itemEnd = clamp(item.end)
      if (toMs(itemEnd) < toMs(itemStart)) itemEnd = itemStart
      return { ...item, start: itemStart, end: itemEnd }
    })
    .sort((a, b) => toMs(a.start) - toMs(b.start) || a.id.localeCompare(b.id))

  const declared = data.tracks.filter(t => t.trim().length > 0)
  const seen = new Set(declared)
  const tracks = [...declared]
  for (const item of items) {
    if (!seen.has(item.track)) {
      seen.add(item.track)
      tracks.push(item.track)
    }
  }

  const milestones = data.milestones
    .map(m => ({ ...m, date: clamp(m.date) }))
    .sort((a, b) => toMs(a.date) - toMs(b.date) || a.id.localeCompare(b.id))

  return { ...data, end, tracks, items, milestones }
}

// ─── Mermaid gantt ────────────────────────────────────────────────────────────

/** Mermaid treats `:` and `,` as field separators — strip them from labels. */
function ganttLabel(text: string): string {
  return text.replace(/[:,;#]/g, ' ').replace(/\s+/g, ' ').trim()
}

function ganttId(id: string): string {
  return id.replace(/[^A-Za-z0-9_-]/g, '_')
}

function statusTag(status: RoadmapItem['status']): string {
  switch (status) {
    case 'done':
      return 'done, '
    case 'in-progress':
      return 'active, '
    case 'at-risk':
      return 'crit, '
    default:
      return ''
  }
}

const AXIS_FORMAT: Record<RoadmapData['horizonUnit'], string> = {
  week: '%d %b',
  month: '%b %Y',
  quarter: '%b %Y',
}

/**
 * Builds the Mermaid `gantt` body (no fence) for the roadmap. Items are grouped
 * into one section per track; milestones are attached to their track when they
 * name one and collected into a trailing section otherwise.
 */
export function renderGanttMermaid(data: RoadmapData): string {
  const lines: string[] = [
    'gantt',
    `    title ${ganttLabel(data.project)} — Roadmap`,
    '    dateFormat YYYY-MM-DD',
    `    axisFormat ${AXIS_FORMAT[data.horizonUnit]}`,
    '    todayMarker stroke-width:2px,stroke:#C2410C,opacity:0.7',
  ]

  const attached = new Set<string>()

  for (const track of data.tracks) {
    const items = data.items.filter(i => i.track === track)
    if (items.length === 0) continue
    lines.push('', `    section ${ganttLabel(track)}`)
    for (const item of items) {
      lines.push(
        `    ${ganttLabel(item.name)} :${statusTag(item.status)}${ganttId(item.id)}, ${item.start}, ${item.end}`
      )
    }
    for (const m of data.milestones.filter(ms => ms.track === track)) {
      attached.add(m.id)
      lines.push(
        `    ${ganttLabel(m.name)} :${m.criticalPath ? 'crit, ' : ''}milestone, ${ganttId(m.id)}, ${m.date}, 0d`
      )
    }
  }

  const loose = data.milestones.filter(m => !attached.has(m.id))
  if (loose.length > 0) {
    lines.push('', '    section Milestones')
    for (const m of loose) {
      lines.push(
        `    ${ganttLabel(m.name)} :${m.criticalPath ? 'crit, ' : ''}milestone, ${ganttId(m.id)}, ${m.date}, 0d`
      )
    }
  }

  return lines.join('\n')
}

/**
 * Replaces the `<!-- roadmap-gantt -->` placeholder with a fenced Mermaid gantt.
 * Falls back to inserting a Timeline section after the data block (or at the end
 * of the document) when the placeholder is missing.
 */
export function injectGantt(md: string, mermaid: string): string {
  const block = '```mermaid\n' + mermaid + '\n```'
  if (md.includes(GANTT_PLACEHOLDER)) return md.replace(GANTT_PLACEHOLDER, block)

  const existing = md.match(/```mermaid\n[\s\S]*?gantt[\s\S]*?```/)
  if (existing) return md.replace(existing[0], block)

  const section = `\n\n## Timeline\n\n${block}\n`
  const fence = dataFence(md)
  if (fence) return md.slice(0, fence.end) + section + md.slice(fence.end)
  return md.trimEnd() + section
}

// ─── HTML ─────────────────────────────────────────────────────────────────────

function esc(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

interface Tick {
  date: string
  label: string
  pct: number
}

function buildTicks(data: RoadmapData): Tick[] {
  const startMs = toMs(data.start)
  const endMs = toMs(data.end)
  const span = endMs - startMs
  const ticks: Tick[] = []
  const first = new Date(startMs)

  let cursor: Date
  if (data.horizonUnit === 'week') {
    cursor = new Date(startMs)
  } else if (data.horizonUnit === 'quarter') {
    cursor = new Date(Date.UTC(first.getUTCFullYear(), Math.floor(first.getUTCMonth() / 3) * 3, 1))
  } else {
    cursor = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), 1))
  }

  let guard = 0
  while (cursor.getTime() <= endMs && guard++ < 400) {
    const ms = cursor.getTime()
    if (ms >= startMs) {
      const y = cursor.getUTCFullYear()
      const mo = cursor.getUTCMonth()
      let label: string
      if (data.horizonUnit === 'week') {
        label = `${cursor.getUTCDate()} ${MONTHS[mo]}`
      } else if (data.horizonUnit === 'quarter') {
        label = `Q${Math.floor(mo / 3) + 1} ${y}`
      } else {
        // Year suffixes are added in one pass below, once the array is final.
        label = MONTHS[mo]
      }
      ticks.push({ date: toDate(ms), label, pct: ((ms - startMs) / span) * 100 })
    }
    if (data.horizonUnit === 'week') cursor = new Date(ms + 7 * DAY_MS)
    else if (data.horizonUnit === 'quarter')
      cursor = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 3, 1))
    else cursor = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1))
  }

  // The window rarely starts on a period boundary, which would leave the leading
  // partial period unlabelled. Anchor a tick at the left edge when that happens.
  if (ticks.length === 0 || ticks[0].pct > 2) {
    const s = new Date(startMs)
    const label =
      data.horizonUnit === 'week'
        ? `${s.getUTCDate()} ${MONTHS[s.getUTCMonth()]}`
        : data.horizonUnit === 'quarter'
          ? `Q${Math.floor(s.getUTCMonth() / 3) + 1} ${s.getUTCFullYear()}`
          : MONTHS[s.getUTCMonth()]
    ticks.unshift({ date: data.start, label, pct: 0 })
  }

  // Month labels carry the year on the first tick and each January only, so a
  // multi-year window reads "Aug 2026 · Sep · … · Jan 2027 · Feb".
  if (data.horizonUnit === 'month') {
    for (const [i, tick] of ticks.entries()) {
      const d = new Date(toMs(tick.date))
      if (i === 0 || d.getUTCMonth() === 0) tick.label = `${tick.label} ${d.getUTCFullYear()}`
    }
  }

  return ticks
}

function span(data: RoadmapData): number {
  return toMs(data.end) - toMs(data.start)
}

function offsetPct(data: RoadmapData, date: string): number {
  const raw = ((toMs(date) - toMs(data.start)) / span(data)) * 100
  return Math.min(100, Math.max(0, raw))
}

function barGeometry(data: RoadmapData, item: RoadmapItem): { left: number; width: number } {
  const left = offsetPct(data, item.start)
  const right = offsetPct(data, item.end)
  return { left, width: Math.max(1.2, right - left) }
}

function durationDays(item: RoadmapItem): number {
  return Math.max(1, Math.round((toMs(item.end) - toMs(item.start)) / DAY_MS))
}

const HORIZONS: RoadmapHorizon[] = ['now', 'next', 'later']

function horizonCards(data: RoadmapData, horizon: RoadmapHorizon): string {
  const items = data.items.filter(i => i.horizon === horizon)
  if (items.length === 0) {
    return '<p class="rm-empty">Nothing scheduled in this horizon.</p>'
  }
  return items
    .map(item => {
      const deps =
        item.dependsOn.length > 0
          ? `<div class="rm-card-deps">Depends on ${esc(item.dependsOn.join(', '))}</div>`
          : ''
      return `<article class="rm-card rm-s-${item.status}">
            <div class="rm-card-head">
              <span class="rm-track-badge">${esc(item.track)}</span>
              <span class="rm-card-id">${esc(item.id)}</span>
            </div>
            <h4>${esc(item.name)}</h4>
            <div class="rm-card-dates">${esc(prettyDate(item.start))} → ${esc(prettyDate(item.end))} · ${durationDays(item)}d</div>
            ${item.note ? `<p class="rm-card-note">${esc(item.note)}</p>` : ''}
            ${deps}
          </article>`
    })
    .join('\n')
}

function milestoneRail(data: RoadmapData): string {
  if (data.milestones.length === 0) return ''
  const marks = data.milestones
    .map((m: RoadmapMilestone) => {
      const left = offsetPct(data, m.date)
      const classes = [
        'rm-ms',
        `rm-conf-${m.confidence}`,
        m.criticalPath ? 'rm-ms-critical' : '',
      ]
        .filter(Boolean)
        .join(' ')
      return `<div class="${classes}" style="left:${left.toFixed(3)}%" title="${esc(m.id)} — ${esc(m.name)} (${esc(prettyDate(m.date))})">
            <span class="rm-ms-diamond"></span>
            <span class="rm-ms-id">${esc(m.id)}</span>
          </div>`
    })
    .join('\n')
  return `<div class="rm-row rm-row-ms">
        <div class="rm-lane-label">Milestones</div>
        <div class="rm-lane rm-lane-ms">${marks}</div>
      </div>`
}

const BAR_HEIGHT = 26
const BAR_GAP = 6
const LANE_PAD = 9

/**
 * Greedy interval packing so concurrent work in the same track stacks onto its own
 * sub-row instead of drawing two bars on top of each other. Items arrive sorted by
 * start date, which is what makes the first-fit pass correct.
 */
function packRows(items: RoadmapItem[]): Array<{ item: RoadmapItem; row: number }> {
  const rowEnds: number[] = []
  const packed: Array<{ item: RoadmapItem; row: number }> = []

  for (const item of items) {
    const startMs = toMs(item.start)
    let row = rowEnds.findIndex(end => end <= startMs)
    if (row === -1) {
      row = rowEnds.length
      rowEnds.push(0)
    }
    rowEnds[row] = toMs(item.end)
    packed.push({ item, row })
  }

  return packed
}

function laneRows(data: RoadmapData, ticks: Tick[]): string {
  const gridlines = ticks
    .map(t => `<span class="rm-gridline" style="left:${t.pct.toFixed(3)}%"></span>`)
    .join('')

  return data.tracks
    .map(track => {
      const packed = packRows(data.items.filter(i => i.track === track))
      const rowCount = Math.max(1, ...packed.map(p => p.row + 1))
      const laneHeight = LANE_PAD * 2 + rowCount * BAR_HEIGHT + (rowCount - 1) * BAR_GAP

      const bars = packed
        .map(({ item, row }) => {
          const { left, width } = barGeometry(data, item)
          const top = LANE_PAD + row * (BAR_HEIGHT + BAR_GAP)
          return `<div class="rm-bar rm-s-${item.status}" style="left:${left.toFixed(3)}%;width:${width.toFixed(3)}%;top:${top}px" title="${esc(item.id)} — ${esc(item.name)}: ${esc(prettyDate(item.start))} → ${esc(prettyDate(item.end))}">
              <span class="rm-bar-label">${esc(item.name)}</span>
            </div>`
        })
        .join('\n')

      return `<div class="rm-row">
        <div class="rm-lane-label">${esc(track)}</div>
        <div class="rm-lane" style="height:${laneHeight}px">${gridlines}${bars}</div>
      </div>`
    })
    .join('\n')
}

function todayMarker(data: RoadmapData, today: string | undefined): string {
  if (!today) return ''
  const ms = toMs(today)
  if (Number.isNaN(ms) || ms < toMs(data.start) || ms > toMs(data.end)) return ''
  const left = offsetPct(data, today)
  return `<span class="rm-today" style="left:${left.toFixed(3)}%"><span class="rm-today-label">today</span></span>`
}

function milestoneTable(data: RoadmapData): string {
  if (data.milestones.length === 0) return ''
  const rows = data.milestones
    .map(
      m => `<tr${m.criticalPath ? ' class="rm-critical-row"' : ''}>
          <td class="rm-mono">${esc(m.id)}</td>
          <td>${esc(m.name)}${m.criticalPath ? ' <span class="rm-flag">critical path</span>' : ''}</td>
          <td>${esc(prettyDate(m.date))}</td>
          <td>${esc(m.track ?? '—')}</td>
          <td>${esc(m.owner ?? '—')}</td>
          <td><span class="rm-conf rm-conf-${m.confidence}">${esc(m.confidence)}</span></td>
        </tr>`
    )
    .join('\n')
  return `<section class="rm-section">
      <h2>Milestone commitments</h2>
      <table class="rm-table">
        <thead><tr><th>ID</th><th>Milestone</th><th>Target date</th><th>Track</th><th>Owner</th><th>Confidence</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </section>`
}

function riskSection(data: RoadmapData): string {
  if (data.risks.length === 0) return ''
  const rows = data.risks
    .map(
      r => `<tr>
          <td class="rm-mono">${esc(r.id)}</td>
          <td>${esc(r.description)}</td>
          <td><span class="rm-impact rm-impact-${r.impact}">${esc(r.impact)}</span></td>
          <td>${esc(r.affects.length > 0 ? r.affects.join(', ') : '—')}</td>
          <td>${esc(r.mitigation ?? '—')}</td>
        </tr>`
    )
    .join('\n')
  return `<section class="rm-section">
      <h2>Schedule risks</h2>
      <table class="rm-table">
        <thead><tr><th>ID</th><th>Risk</th><th>Impact</th><th>Affects</th><th>Mitigation</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </section>`
}

function assumptionSection(data: RoadmapData): string {
  if (data.assumptions.length === 0) return ''
  const items = data.assumptions.map(a => `<li>${esc(a)}</li>`).join('\n')
  return `<section class="rm-section">
      <h2>Assumptions — violate one and the dates move</h2>
      <ul class="rm-list">${items}</ul>
    </section>`
}

export interface RoadmapHtmlOptions {
  /** Draws the "today" line. Defaults to `data.generated`. */
  today?: string
  /** Provenance line in the footer. */
  source?: string
}

/**
 * Renders the whole roadmap as one self-contained HTML page: no scripts, no web
 * fonts, no external stylesheets — so it opens from disk, survives being emailed
 * around, and exports to PDF through the browser's print dialog.
 */
export function renderRoadmapHtml(input: RoadmapData, options: RoadmapHtmlOptions = {}): string {
  const data = normaliseRoadmap(input)
  const ticks = buildTicks(data)
  const today = options.today ?? data.generated
  const source = options.source ?? 'aaid_artifacts/planning/project-plan/project-plan.md'

  // Ticks are centred on their position, so the ones at the very edges are pulled
  // back inside the axis instead — otherwise half the label clips off the page.
  const axisTicks = ticks
    .map(t => {
      const edge = t.pct < 1 ? ' rm-tick-start' : t.pct > 98 ? ' rm-tick-end' : ''
      return `<span class="rm-tick${edge}" style="left:${t.pct.toFixed(3)}%">${esc(t.label)}</span>`
    })
    .join('')

  const horizonColumns = HORIZONS.map(
    h => `<div class="rm-horizon rm-h-${h}">
          <h3>${HORIZON_LABELS[h]}</h3>
          ${horizonCards(data, h)}
        </div>`
  ).join('\n')

  const dependencies = data.items.filter(i => i.dependsOn.length > 0)
  const dependencySection =
    dependencies.length === 0
      ? ''
      : `<section class="rm-section">
      <h2>Sequencing constraints</h2>
      <ul class="rm-list">
        ${dependencies
          .map(
            i =>
              `<li><span class="rm-mono">${esc(i.id)}</span> ${esc(i.name)} — cannot start before ${esc(i.dependsOn.join(', '))}</li>`
          )
          .join('\n')}
      </ul>
    </section>`

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(data.project)} — Roadmap</title>
<style>
  :root {
    --ink: #0B1220;
    --ink-soft: #333B49;
    --muted: #667085;
    --paper: #FFFFFF;
    --paper-alt: #F5F6F8;
    --line: #E1E4E9;
    --accent: #0E7C86;
    --accent-dark: #0A5C64;
    --accent-soft: #E4F2F1;
    --planned: #7C8AA0;
    --active: #0E7C86;
    --done: #3F8F5B;
    --risk: #C2410C;
    --font-body: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
    --font-mono: 'JetBrains Mono', 'Cascadia Mono', Consolas, 'Courier New', monospace;
  }
  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: var(--font-body);
    font-size: 14px;
    line-height: 1.6;
    color: var(--ink-soft);
    background: var(--paper-alt);
    -webkit-font-smoothing: antialiased;
  }
  .rm-page { max-width: 1180px; margin: 0 auto; padding: 40px 32px 64px; background: var(--paper); }

  /* ---------- header ---------- */
  .rm-head { border-bottom: 2px solid var(--ink); padding-bottom: 20px; margin-bottom: 28px; }
  .rm-eyebrow {
    font-family: var(--font-mono); font-size: 11px; letter-spacing: 0.14em;
    text-transform: uppercase; color: var(--muted);
  }
  .rm-head h1 { font-size: 32px; line-height: 1.2; color: var(--ink); margin: 6px 0 8px; }
  .rm-sub { font-size: 15px; color: var(--muted); max-width: 70ch; }
  .rm-meta { display: flex; flex-wrap: wrap; gap: 8px 20px; margin-top: 16px; font-size: 12px; color: var(--muted); }
  .rm-meta strong { color: var(--ink-soft); font-weight: 600; }

  h2 { font-size: 18px; color: var(--ink); margin-bottom: 14px; }
  h2::before {
    content: ""; display: inline-block; width: 8px; height: 8px;
    background: var(--accent); margin-right: 10px; vertical-align: 2px;
  }
  .rm-section { margin-top: 40px; page-break-inside: avoid; }

  /* ---------- horizons ---------- */
  .rm-horizons { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; }
  .rm-horizon { background: var(--paper-alt); border: 1px solid var(--line); border-radius: 6px; padding: 16px; }
  .rm-horizon h3 {
    font-size: 12px; letter-spacing: 0.1em; text-transform: uppercase;
    color: var(--accent-dark); margin-bottom: 12px; padding-bottom: 8px; border-bottom: 1px solid var(--line);
  }
  .rm-card {
    background: var(--paper); border: 1px solid var(--line); border-left: 3px solid var(--planned);
    border-radius: 4px; padding: 12px; margin-bottom: 10px;
  }
  .rm-card:last-child { margin-bottom: 0; }
  .rm-card.rm-s-in-progress { border-left-color: var(--active); }
  .rm-card.rm-s-done        { border-left-color: var(--done); }
  .rm-card.rm-s-at-risk     { border-left-color: var(--risk); }
  .rm-card-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 6px; }
  .rm-track-badge {
    font-size: 10px; letter-spacing: 0.06em; text-transform: uppercase;
    background: var(--accent-soft); color: var(--accent-dark); padding: 2px 7px; border-radius: 3px;
  }
  .rm-card-id { font-family: var(--font-mono); font-size: 11px; color: var(--muted); }
  .rm-card h4 { font-size: 14px; color: var(--ink); line-height: 1.35; }
  .rm-card-dates { font-family: var(--font-mono); font-size: 11px; color: var(--muted); margin-top: 4px; }
  .rm-card-note { font-size: 12.5px; margin-top: 8px; }
  .rm-card-deps { font-size: 11px; color: var(--risk); margin-top: 8px; }
  .rm-empty { font-size: 12.5px; color: var(--muted); font-style: italic; }

  /* ---------- timeline ---------- */
  .rm-timeline { border: 1px solid var(--line); border-radius: 6px; padding: 0 0 8px; overflow: hidden; }
  .rm-axis { position: relative; height: 30px; border-bottom: 1px solid var(--line); background: var(--paper-alt); }
  .rm-axis-inner { position: absolute; inset: 0 16px 0 176px; }
  .rm-tick {
    position: absolute; top: 8px; transform: translateX(-50%);
    font-family: var(--font-mono); font-size: 10px; color: var(--muted); white-space: nowrap;
  }
  .rm-tick-start { transform: none; }
  .rm-tick-end { transform: translateX(-100%); }
  .rm-row { display: flex; align-items: stretch; border-bottom: 1px solid var(--line); }
  .rm-row:last-child { border-bottom: none; }
  .rm-lane-label {
    flex: 0 0 176px; padding: 12px 16px; font-size: 12px; font-weight: 600; color: var(--ink);
    background: var(--paper-alt); border-right: 1px solid var(--line); display: flex; align-items: center;
  }
  .rm-lane { position: relative; flex: 1; min-height: 46px; margin-right: 16px; }
  .rm-gridline { position: absolute; top: 0; bottom: 0; width: 1px; background: var(--line); }
  .rm-bar {
    position: absolute; height: 26px; border-radius: 4px; display: flex; align-items: center;
    padding: 0 8px; overflow: hidden; background: var(--planned); color: #fff;
  }
  .rm-bar.rm-s-in-progress { background: var(--active); }
  .rm-bar.rm-s-done        { background: var(--done); }
  .rm-bar.rm-s-at-risk     { background: var(--risk); }
  .rm-bar-label { font-size: 11.5px; font-weight: 500; white-space: nowrap; }
  .rm-row-ms .rm-lane-ms { min-height: 40px; }
  .rm-ms { position: absolute; top: 6px; transform: translateX(-50%); text-align: center; }
  .rm-ms-diamond {
    display: block; width: 11px; height: 11px; margin: 0 auto 3px;
    background: var(--ink); transform: rotate(45deg); border-radius: 2px;
  }
  .rm-ms-critical .rm-ms-diamond { background: var(--risk); }
  .rm-conf-low .rm-ms-diamond { background: var(--paper); border: 1.5px dashed var(--muted); }
  .rm-ms-id { font-family: var(--font-mono); font-size: 9.5px; color: var(--muted); white-space: nowrap; }
  .rm-today { position: absolute; top: 0; bottom: 0; width: 2px; background: var(--risk); opacity: 0.65; }
  .rm-today-label {
    position: absolute; top: -1px; left: 4px; font-family: var(--font-mono);
    font-size: 9px; color: var(--risk); text-transform: uppercase; letter-spacing: 0.08em;
  }

  .rm-legend { display: flex; flex-wrap: wrap; gap: 16px; margin: 14px 0 0; font-size: 11.5px; color: var(--muted); }
  .rm-legend span.rm-key { display: inline-block; width: 12px; height: 12px; border-radius: 3px; margin-right: 6px; vertical-align: -2px; }

  /* ---------- tables ---------- */
  .rm-table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
  .rm-table th {
    text-align: left; padding: 9px 12px; background: var(--paper-alt); color: var(--ink);
    font-size: 11px; letter-spacing: 0.06em; text-transform: uppercase; border-bottom: 1px solid var(--line);
  }
  .rm-table td { padding: 9px 12px; border-bottom: 1px solid var(--line); vertical-align: top; }
  .rm-critical-row td { background: #FEF6F2; }
  .rm-mono { font-family: var(--font-mono); font-size: 11.5px; color: var(--muted); white-space: nowrap; }
  .rm-flag {
    font-size: 10px; text-transform: uppercase; letter-spacing: 0.06em;
    color: var(--risk); border: 1px solid var(--risk); border-radius: 3px; padding: 1px 5px;
  }
  .rm-conf, .rm-impact { font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; }
  .rm-conf-high, .rm-impact-low { color: var(--done); }
  .rm-conf-medium, .rm-impact-medium { color: var(--accent-dark); }
  .rm-conf-low, .rm-impact-high { color: var(--risk); }
  .rm-list { padding-left: 20px; font-size: 13px; }
  .rm-list li { margin-bottom: 6px; }

  .rm-foot {
    margin-top: 48px; padding-top: 16px; border-top: 1px solid var(--line);
    font-size: 11px; color: var(--muted); display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px;
  }

  @media print {
    body { background: var(--paper); }
    .rm-page { max-width: none; padding: 0; }
    .rm-section, .rm-timeline, .rm-horizon { page-break-inside: avoid; }
    .rm-bar, .rm-track-badge, .rm-critical-row td { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  }
  @media (max-width: 780px) {
    .rm-horizons { grid-template-columns: 1fr; }
    .rm-lane-label { flex-basis: 110px; padding: 10px; }
    .rm-axis-inner { inset: 0 16px 0 110px; }
  }
</style>
</head>
<body>
<div class="rm-page">

  <header class="rm-head">
    <div class="rm-eyebrow">Roadmap · derived from the project plan</div>
    <h1>${esc(data.project)}</h1>
    ${data.subtitle ? `<p class="rm-sub">${esc(data.subtitle)}</p>` : ''}
    <div class="rm-meta">
      <span><strong>Window:</strong> ${esc(prettyDate(data.start))} → ${esc(prettyDate(data.end))}</span>
      <span><strong>Tracks:</strong> ${data.tracks.length}</span>
      <span><strong>Items:</strong> ${data.items.length}</span>
      <span><strong>Milestones:</strong> ${data.milestones.length}</span>
      ${data.generated ? `<span><strong>Generated:</strong> ${esc(data.generated)}</span>` : ''}
    </div>
  </header>

  <section class="rm-section" style="margin-top:0">
    <h2>Now · Next · Later</h2>
    <div class="rm-horizons">
${horizonColumns}
    </div>
  </section>

  <section class="rm-section">
    <h2>Delivery timeline</h2>
    <div class="rm-timeline">
      <div class="rm-axis"><div class="rm-axis-inner">${axisTicks}${todayMarker(data, today)}</div></div>
${milestoneRail(data)}
${laneRows(data, ticks)}
    </div>
    <div class="rm-legend">
      <span><span class="rm-key" style="background:var(--planned)"></span>Planned</span>
      <span><span class="rm-key" style="background:var(--active)"></span>In progress</span>
      <span><span class="rm-key" style="background:var(--done)"></span>Done</span>
      <span><span class="rm-key" style="background:var(--risk)"></span>At risk</span>
      <span><span class="rm-key" style="background:var(--ink);transform:rotate(45deg);width:10px;height:10px"></span>Milestone</span>
    </div>
  </section>

${milestoneTable(data)}
${dependencySection}
${assumptionSection(data)}
${riskSection(data)}

  <footer class="rm-foot">
    <span>${esc(data.project)} — Roadmap</span>
    <span>Derived from ${esc(source)} · regenerate with <code>aaid roadmap</code></span>
  </footer>

</div>
</body>
</html>
`
}
