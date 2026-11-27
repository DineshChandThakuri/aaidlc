import yaml from 'js-yaml'
import { prDataSchema, type PrData } from './pr-summary.js'
import { LEVEL_DESCRIPTIONS } from '../../types/attribution.types.js'

/**
 * The attribution section of a PR body: a human-readable table plus a hidden
 * canonical data block. The table is generated from the block, so the view a
 * reviewer reads and the data a dashboard scrapes cannot disagree.
 */

const MARKER_START = '<!-- aaid-pr-data'
const MARKER_END = '-->'
const SECTION_HEADING = '### 🤖 AAID assistance'

function gateLine(gates: Record<string, string>): string {
  const entries = Object.entries(gates).sort(([a], [b]) => a.localeCompare(b))
  if (entries.length === 0) return '—'
  return entries
    .map(([name, value]) => {
      if (value === 'pass') return `${name} ✓`
      if (value === 'fail') return `${name} ✗`
      return `${name} ${value}`   // numeric metric such as coverage
    })
    .join(' · ')
}

/** Renders the section, data block included. */
export function renderPrSection(data: PrData): string {
  const { commits } = data

  const commitCell = commits.unattributed > 0
    ? `${commits.attributed} of ${commits.total} attributed`
    : `${commits.total}`

  const rows: Array<[string, string]> = [
    ['Level', `\`${data.level}\` — ${LEVEL_DESCRIPTIONS[data.level]}`],
    ['Agents', data.agents.length > 0 ? data.agents.join(', ') : '—'],
    ['Stories', data.stories.length > 0 ? data.stories.join(', ') : '—'],
    ['Gates', gateLine(data.gates)],
    ['Commits', commitCell],
    ['Changes', `+${data.insertions.toLocaleString()} −${data.deletions.toLocaleString()}`],
  ]

  const lines = [
    SECTION_HEADING,
    '',
    '| | |',
    '|---|---|',
    ...rows.map(([k, v]) => `| **${k}** | ${v} |`),
    '',
  ]

  if (commits.unattributed > 0) {
    lines.push(
      `> ${commits.unattributed} commit(s) carry no attribution — made before aaid was ` +
      `installed here, or with the hook bypassed.`,
      ''
    )
  }

  lines.push(
    `<!-- aaid-pr-data`,
    yaml.dump(data, { lineWidth: 100, sortKeys: false }).trimEnd(),
    `-->`,
    ''
  )

  return lines.join('\n')
}

/**
 * Appends or replaces the section in an existing body, so re-running after more
 * commits updates the numbers instead of stacking a second block.
 */
export function upsertPrSection(body: string, data: PrData): string {
  const section = renderPrSection(data)
  const existing = findSection(body)

  if (!existing) {
    const base = body.trimEnd()
    return base.length > 0 ? `${base}\n\n---\n\n${section}` : section
  }

  return body.slice(0, existing.start) + section + body.slice(existing.end)
}

/** Locates a previously written section, from its heading through its data block. */
function findSection(body: string): { start: number; end: number } | null {
  const headingIdx = body.indexOf(SECTION_HEADING)
  if (headingIdx === -1) return null

  const dataIdx = body.indexOf(MARKER_START, headingIdx)
  if (dataIdx === -1) return { start: headingIdx, end: body.length }

  const closeIdx = body.indexOf(MARKER_END, dataIdx + MARKER_START.length)
  if (closeIdx === -1) return { start: headingIdx, end: body.length }

  let end = closeIdx + MARKER_END.length
  if (body[end] === '\n') end++
  return { start: headingIdx, end }
}

/**
 * Reads the data block back out of a PR body. Returns null when absent or
 * invalid — a body edited by hand must not crash a consumer.
 */
export function parsePrData(body: string): PrData | null {
  const dataIdx = body.indexOf(MARKER_START)
  if (dataIdx === -1) return null

  const closeIdx = body.indexOf(MARKER_END, dataIdx + MARKER_START.length)
  if (closeIdx === -1) return null

  const raw = body.slice(dataIdx + MARKER_START.length, closeIdx)

  try {
    const parsed = prDataSchema.safeParse(yaml.load(raw))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}
