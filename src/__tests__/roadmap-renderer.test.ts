import {
  DATA_MARKER,
  GANTT_PLACEHOLDER,
  RoadmapDataError,
  extractRoadmapData,
  injectGantt,
  normaliseRoadmap,
  renderGanttMermaid,
  renderRoadmapHtml,
} from '../core/roadmap-renderer.js'
import { RoadmapDataSchema, type RoadmapData } from '../types/roadmap.types.js'

const DATA_YAML = `project: Atlas
subtitle: MVP through first paying customer
generated: 2026-08-01
horizonUnit: month
start: 2026-08-03
end: 2027-02-26
tracks: [Engineering, QA]
items:
  - id: P-01
    name: Ingest service
    track: Engineering
    start: 2026-08-03
    end: 2026-09-11
    horizon: now
    status: in-progress
    note: Streaming ingest live behind a flag
    dependsOn: []
  - id: P-02
    name: Reconciliation engine
    track: Engineering
    start: 2026-09-01
    end: 2026-10-30
    horizon: next
    status: at-risk
    dependsOn: [P-01]
  - id: P-03
    name: Hardening and UAT
    track: QA
    start: 2026-11-02
    end: 2027-02-26
    horizon: later
    status: planned
milestones:
  - id: M-01
    name: MVP feature complete
    date: 2026-10-30
    track: Engineering
    owner: Tech Lead
    confidence: high
    criticalPath: true
  - id: M-02
    name: UAT sign-off
    date: 2027-02-19
    confidence: low
    criticalPath: false
assumptions:
  - Two backend engineers stay allocated through October
risks:
  - id: SR-01
    description: Vendor sandbox access slips
    impact: high
    affects: [P-01]
    mitigation: Contract the sandbox in week 1
`

function roadmapMd(yamlBody = DATA_YAML): string {
  return `# Atlas — Roadmap

${DATA_MARKER}
\`\`\`yaml
${yamlBody}\`\`\`

${GANTT_PLACEHOLDER}

## Executive summary

Ships the ingest path first.
`
}

function parse(yamlOverrides: Partial<RoadmapData> = {}): RoadmapData {
  const data = extractRoadmapData(roadmapMd())
  return normaliseRoadmap(RoadmapDataSchema.parse({ ...data, ...yamlOverrides }))
}

describe('extractRoadmapData', () => {
  it('pulls and validates the roadmap-data block', () => {
    const data = extractRoadmapData(roadmapMd())

    expect(data.project).toBe('Atlas')
    expect(data.items).toHaveLength(3)
    expect(data.milestones).toHaveLength(2)
  })

  it('applies schema defaults for omitted fields', () => {
    const data = extractRoadmapData(roadmapMd())
    const hardening = data.items.find(i => i.id === 'P-03')!

    expect(hardening.status).toBe('planned')
    expect(hardening.dependsOn).toEqual([])
    expect(data.milestones.find(m => m.id === 'M-02')!.criticalPath).toBe(false)
  })

  it('derives track order from items when tracks is omitted', () => {
    const withoutTracks = DATA_YAML.replace('tracks: [Engineering, QA]\n', '')
    const data = extractRoadmapData(roadmapMd(withoutTracks))

    expect(data.tracks).toEqual(['Engineering', 'QA'])
  })

  it('sorts items by start date and clamps dates into the window', () => {
    const shortened = DATA_YAML.replace('end: 2027-02-26', 'end: 2026-12-31')
    const data = extractRoadmapData(roadmapMd(shortened))

    expect(data.items.map(i => i.id)).toEqual(['P-01', 'P-02', 'P-03'])
    expect(data.items.find(i => i.id === 'P-03')!.end).toBe('2026-12-31')
    expect(data.milestones.find(m => m.id === 'M-02')!.date).toBe('2026-12-31')
  })

  it('throws a listing of schema issues when the block is invalid', () => {
    const broken = DATA_YAML.replace('start: 2026-08-03\n    end: 2026-09-11', 'start: Q3\n    end: 2026-09-11')

    expect(() => extractRoadmapData(roadmapMd(broken))).toThrow(RoadmapDataError)
    expect(() => extractRoadmapData(roadmapMd(broken))).toThrow(/YYYY-MM-DD/)
  })

  it('throws when there is no data block at all', () => {
    expect(() => extractRoadmapData('# Atlas — Roadmap\n\nNo data here.\n')).toThrow(
      /roadmap-data/
    )
  })

  it('ignores unrelated yaml fences', () => {
    const md = `# Atlas — Roadmap

\`\`\`yaml
name: some-ci-job
on: [push]
\`\`\`

${DATA_MARKER}
\`\`\`yaml
${DATA_YAML}\`\`\`
`
    expect(extractRoadmapData(md).project).toBe('Atlas')
  })
})

describe('renderGanttMermaid', () => {
  it('emits one section per track with mapped status tags', () => {
    const gantt = renderGanttMermaid(parse())

    expect(gantt.startsWith('gantt')).toBe(true)
    expect(gantt).toContain('section Engineering')
    expect(gantt).toContain('section QA')
    expect(gantt).toContain('Ingest service :active, P-01, 2026-08-03, 2026-09-11')
    expect(gantt).toContain('Reconciliation engine :crit, P-02, 2026-09-01, 2026-10-30')
    expect(gantt).toContain('Hardening and UAT :P-03, 2026-11-02, 2027-02-26')
  })

  it('attaches milestones to their track and collects the rest', () => {
    const gantt = renderGanttMermaid(parse())
    const engineeringSection = gantt.split('section QA')[0]

    // M-01 is criticalPath, so it keeps the crit tag inside its track section.
    expect(engineeringSection).toContain('MVP feature complete :crit, milestone, M-01, 2026-10-30, 0d')
    expect(gantt).toContain('section Milestones')
    expect(gantt).toContain('UAT sign-off :milestone, M-02, 2027-02-19, 0d')
  })

  it('strips mermaid field separators from labels', () => {
    const data = parse()
    data.items[0].name = 'Ingest: phase one, part A'
    const gantt = renderGanttMermaid(data)

    expect(gantt).toContain('Ingest phase one part A :active, P-01')
  })

  it('switches the axis format for week granularity', () => {
    expect(renderGanttMermaid(parse({ horizonUnit: 'week' }))).toContain('axisFormat %d %b')
  })
})

describe('injectGantt', () => {
  it('replaces the placeholder with a fenced mermaid block', () => {
    const out = injectGantt(roadmapMd(), 'gantt\n    title X')

    expect(out).not.toContain(GANTT_PLACEHOLDER)
    expect(out).toContain('```mermaid\ngantt\n    title X\n```')
  })

  it('replaces an existing gantt on a second render instead of appending', () => {
    const first = injectGantt(roadmapMd(), 'gantt\n    title first')
    const second = injectGantt(first, 'gantt\n    title second')

    expect(second).toContain('title second')
    expect(second).not.toContain('title first')
    expect(second.match(/```mermaid/g)).toHaveLength(1)
  })

  it('inserts a Timeline section after the data block when no placeholder exists', () => {
    const md = `# Atlas — Roadmap\n\n${DATA_MARKER}\n\`\`\`yaml\n${DATA_YAML}\`\`\`\n\n## Executive summary\n`
    const out = injectGantt(md, 'gantt\n    title X')

    expect(out).toContain('## Timeline')
    expect(out.indexOf('## Timeline')).toBeLessThan(out.indexOf('## Executive summary'))
  })
})

describe('renderRoadmapHtml', () => {
  const html = renderRoadmapHtml(parse(), { today: '2026-09-15' })

  it('is a self-contained page with no external requests', () => {
    expect(html).toContain('<!DOCTYPE html>')
    expect(html).not.toMatch(/<script/i)
    expect(html).not.toMatch(/https?:\/\//)
    expect(html).not.toMatch(/<link[^>]+stylesheet/i)
  })

  it('renders a lane per track and a bar per item', () => {
    expect(html).toContain('>Engineering</div>')
    expect(html).toContain('>QA</div>')
    expect(html.match(/class="rm-bar /g)).toHaveLength(3)
    expect(html).toContain('rm-bar rm-s-at-risk')
  })

  it('positions bars as percentages of the window', () => {
    // P-01 starts on the window's first day, so its bar pins to the left edge.
    expect(html).toMatch(/class="rm-bar rm-s-in-progress" style="left:0\.000%;width:1[0-9]\.\d{3}%/)
  })

  it('stacks overlapping items in the same lane onto separate sub-rows', () => {
    // P-01 (Aug 3 → Sep 11) and P-02 (Sep 1 → Oct 30) overlap in Engineering.
    const tops = [...html.matchAll(/;top:(\d+)px"/g)].map(m => Number(m[1]))

    expect(new Set(tops).size).toBeGreaterThan(1)
  })

  it('draws the horizon columns with every item placed', () => {
    expect(html).toContain('>Now</h3>')
    expect(html).toContain('>Next</h3>')
    expect(html).toContain('>Later</h3>')
    expect(html).toContain('Streaming ingest live behind a flag')
    expect(html).toContain('Depends on P-01')
  })

  it('marks the critical path and low-confidence milestones', () => {
    expect(html).toContain('rm-ms-critical')
    expect(html).toContain('rm-conf-low')
    expect(html).toContain('critical path')
  })

  it('draws a today line only when today falls inside the window', () => {
    expect(html).toContain('class="rm-today"')
    expect(renderRoadmapHtml(parse(), { today: '2028-01-01' })).not.toContain('class="rm-today"')
  })

  it('renders the risk and assumption sections', () => {
    expect(html).toContain('Vendor sandbox access slips')
    expect(html).toContain('Two backend engineers stay allocated through October')
  })

  it('escapes HTML in user-supplied text', () => {
    const data = parse()
    data.items[0].name = '<img src=x onerror="alert(1)">'
    const escaped = renderRoadmapHtml(data)

    expect(escaped).not.toContain('<img src=x')
    expect(escaped).toContain('&lt;img src=x')
  })

  it('extends a degenerate window rather than dividing by zero', () => {
    const flat = renderRoadmapHtml(parse({ start: '2026-08-03', end: '2026-08-03' }))

    expect(flat).not.toContain('NaN')
    expect(flat).not.toContain('Infinity')
  })
})
