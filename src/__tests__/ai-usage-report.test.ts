import os from 'os'
import path from 'path'
import fs from 'fs-extra'
import { execFileSync } from 'node:child_process'
import {
  buildAiUsageReport,
  renderAiUsageMarkdown,
  renderAiUsageCsv,
} from '../core/reports/ai-usage.report.js'

/**
 * Exercises the real git plumbing rather than a mock: the whole point of trailer
 * reporting is that `git log --format=%(trailers:…)` parses them for us, so a mock
 * would test our assumptions instead of git's behaviour.
 */

function tmpRepo(): string {
  return path.join(os.tmpdir(), `aaid-usage-${Date.now()}-${Math.random().toString(36).slice(2)}`)
}

function git(args: string[], cwd: string): void {
  execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
}

let counter = 0

function commit(
  cwd: string,
  subject: string,
  trailers: string[] = [],
  opts: { author?: string; email?: string } = {}
): void {
  counter++
  fs.writeFileSync(path.join(cwd, `file-${counter}.txt`), `content ${counter}\n`)
  git(['add', '-A'], cwd)

  const message = trailers.length > 0 ? `${subject}\n\n${trailers.join('\n')}` : subject
  const args = ['commit', '-m', message]
  if (opts.author) {
    args.push(`--author=${opts.author} <${opts.email ?? 'x@example.com'}>`)
  }
  git(args, cwd)
}

describe('buildAiUsageReport', () => {
  let dir: string

  beforeEach(async () => {
    dir = tmpRepo()
    await fs.ensureDir(dir)
    git(['init', '-q', '.'], dir)
    git(['config', 'user.email', 'dev@example.com'], dir)
    git(['config', 'user.name', 'Dev One'], dir)
  })

  afterEach(async () => { await fs.remove(dir) })

  test('counts commits per level and computes the assisted share', () => {
    commit(dir, 'feat: a', ['AAID-Level: agent-authored', 'AAID-Agents: dev'])
    commit(dir, 'feat: b', ['AAID-Level: agent-assisted'])
    commit(dir, 'chore: c', ['AAID-Level: human'])

    const report = buildAiUsageReport(dir)

    expect(report.totalCommits).toBe(3)
    expect(report.byLevel['agent-authored'].commits).toBe(1)
    expect(report.byLevel['agent-assisted'].commits).toBe(1)
    expect(report.byLevel['human'].commits).toBe(1)
    // 2 of 3 attributed commits were assisted.
    expect(report.assistedShare).toBeCloseTo(2 / 3)
  })

  test('excludes untrailered commits from the share rather than calling them human', () => {
    commit(dir, 'feat: instrumented', ['AAID-Level: agent-authored'])
    commit(dir, 'chore: legacy commit, no trailers')

    const report = buildAiUsageReport(dir)

    expect(report.unattributed).toBe(1)
    expect(report.byLevel['human'].commits).toBe(0)
    // The one attributed commit was assisted → 100%, not 50%.
    expect(report.assistedShare).toBe(1)
  })

  test('reports zeroes on an empty repository instead of throwing', () => {
    const report = buildAiUsageReport(dir)
    expect(report.totalCommits).toBe(0)
    expect(report.assistedShare).toBe(0)
    expect(report.groups).toEqual([])
  })

  test('derives gate-pass rate from the gates trailer', () => {
    commit(dir, 'feat: passing', [
      'AAID-Level: agent-authored',
      'AAID-Gates: code-standards=pass,test-coverage=91',
    ])
    commit(dir, 'feat: failing', [
      'AAID-Level: agent-authored',
      'AAID-Gates: code-standards=fail',
    ])

    const stats = buildAiUsageReport(dir).byLevel['agent-authored']
    expect(stats.gated).toBe(2)
    expect(stats.gatePassed).toBe(1)
  })

  test('a numeric gate metric is not treated as a failure', () => {
    commit(dir, 'feat: coverage only', [
      'AAID-Level: agent-authored',
      'AAID-Gates: test-coverage=64',
    ])
    const stats = buildAiUsageReport(dir).byLevel['agent-authored']
    expect(stats.gated).toBe(1)
    expect(stats.gatePassed).toBe(1)
  })

  test('commits with no gates trailer are excluded from the gate rate', () => {
    commit(dir, 'feat: ungated', ['AAID-Level: agent-authored'])
    const stats = buildAiUsageReport(dir).byLevel['agent-authored']
    expect(stats.gated).toBe(0)
  })

  test('groups by story', () => {
    commit(dir, 'feat: a', ['AAID-Level: agent-authored', 'AAID-Story: STORY-1'])
    commit(dir, 'feat: b', ['AAID-Level: agent-authored', 'AAID-Story: STORY-1'])
    commit(dir, 'feat: c', ['AAID-Level: agent-authored', 'AAID-Story: STORY-2'])

    const report = buildAiUsageReport(dir, { groupBy: 'story' })
    const byKey = Object.fromEntries(report.groups.map(g => [g.key, g.commits]))
    expect(byKey['STORY-1']).toBe(2)
    expect(byKey['STORY-2']).toBe(1)
  })

  test('aggregate identity refuses to split by person', () => {
    commit(dir, 'feat: a', ['AAID-Level: agent-authored'], { author: 'Alice', email: 'a@x.com' })
    commit(dir, 'feat: b', ['AAID-Level: agent-authored'], { author: 'Bob', email: 'b@x.com' })

    const report = buildAiUsageReport(dir, { groupBy: 'author', identity: 'aggregate' })
    expect(report.groups).toHaveLength(1)
    expect(report.groups[0].key).toBe('all contributors')
  })

  test('pseudonymous identity gives distribution shape without names', () => {
    commit(dir, 'feat: a', ['AAID-Level: agent-authored'], { author: 'Alice', email: 'a@x.com' })
    commit(dir, 'feat: b', ['AAID-Level: agent-authored'], { author: 'Bob', email: 'b@x.com' })

    const report = buildAiUsageReport(dir, { groupBy: 'author', identity: 'pseudonymous' })

    expect(report.groups).toHaveLength(2)
    for (const g of report.groups) {
      expect(g.key).toMatch(/^contributor-[0-9a-f]{6}$/)
      expect(g.key).not.toMatch(/alice|bob|@x\.com/i)
    }
  })

  test('pseudonyms are stable for the same author', () => {
    commit(dir, 'feat: a', ['AAID-Level: agent-authored'], { author: 'Alice', email: 'a@x.com' })
    commit(dir, 'feat: b', ['AAID-Level: agent-authored'], { author: 'Alice', email: 'a@x.com' })

    const report = buildAiUsageReport(dir, { groupBy: 'author', identity: 'pseudonymous' })
    expect(report.groups).toHaveLength(1)
    expect(report.groups[0].commits).toBe(2)
  })

  test('named identity uses real names', () => {
    commit(dir, 'feat: a', ['AAID-Level: agent-authored'], { author: 'Alice', email: 'a@x.com' })
    const report = buildAiUsageReport(dir, { groupBy: 'author', identity: 'named' })
    expect(report.groups[0].key).toBe('Alice')
  })

  test('an unknown level value counts as unattributed, not as a new level', () => {
    commit(dir, 'feat: a', ['AAID-Level: ai-assisted'])   // not one of ours
    const report = buildAiUsageReport(dir)
    expect(report.unattributed).toBe(1)
  })
})

describe('rendering', () => {
  let dir: string

  beforeEach(async () => {
    dir = tmpRepo()
    await fs.ensureDir(dir)
    git(['init', '-q', '.'], dir)
    git(['config', 'user.email', 'dev@example.com'], dir)
    git(['config', 'user.name', 'Dev One'], dir)
  })

  afterEach(async () => { await fs.remove(dir) })

  test('markdown states the window, the levels and the audit caveat', () => {
    commit(dir, 'feat: a', ['AAID-Level: agent-authored', 'AAID-Gates: code-standards=pass'])
    const md = renderAiUsageMarkdown(buildAiUsageReport(dir, { since: '30.days' }), 'acme')

    expect(md).toContain('# AI assistance — acme')
    expect(md).toContain('30.days')
    expect(md).toContain('`agent-authored`')
    expect(md).toContain('not for audit or billing')
  })

  test('markdown explains an empty window rather than rendering an empty table', () => {
    const md = renderAiUsageMarkdown(buildAiUsageReport(dir), 'acme')
    expect(md).toContain('No commits in this window')
    expect(md).not.toContain('| Level |')
  })

  test('markdown flags unattributed commits as excluded', () => {
    commit(dir, 'chore: legacy')
    const md = renderAiUsageMarkdown(buildAiUsageReport(dir), 'acme')
    expect(md).toContain('rather than counted as human')
  })

  test('csv has a header and one row per group', () => {
    commit(dir, 'feat: a', ['AAID-Level: agent-authored'])
    commit(dir, 'chore: b', ['AAID-Level: human'])

    const csv = renderAiUsageCsv(buildAiUsageReport(dir)).trim().split('\n')
    expect(csv[0]).toBe('group,commits,insertions,deletions,assisted_commits,gated_commits,gate_passed')
    expect(csv).toHaveLength(3)
  })
})

// ---------------------------------------------------------------------------
// The AI-assisted column. Grouping by author / month / story collapses the level
// dimension into the key, so without this the report named for AI assistance
// reported none of it.
// ---------------------------------------------------------------------------

describe('AI-assisted column', () => {
  let dir: string

  beforeEach(async () => {
    dir = tmpRepo()
    await fs.ensureDir(dir)
    git(['init', '-q', '.'], dir)
    git(['config', 'user.email', 'dev@example.com'], dir)
    git(['config', 'user.name', 'Dev One'], dir)
  })

  afterEach(async () => { await fs.remove(dir) })

  test('counts every non-human level as assisted', () => {
    commit(dir, 'a', ['AAID-Level: agent-authored'])
    commit(dir, 'b', ['AAID-Level: agent-assisted'])
    commit(dir, 'c', ['AAID-Level: agent-reviewed'])
    commit(dir, 'd', ['AAID-Level: human'])

    const report = buildAiUsageReport(dir, { groupBy: 'month' })
    expect(report.groups).toHaveLength(1)
    expect(report.groups[0].assisted).toBe(3)
    expect(report.groups[0].commits).toBe(4)
  })

  test('an unattributed commit is not counted as assisted', () => {
    commit(dir, 'a', ['AAID-Level: agent-assisted'])
    commit(dir, 'b')  // no trailer

    const report = buildAiUsageReport(dir, { groupBy: 'month' })
    expect(report.groups[0].assisted).toBe(1)
    expect(report.groups[0].commits).toBe(2)
  })

  test('the column appears for a non-level grouping, with the count shown', () => {
    commit(dir, 'a', ['AAID-Level: agent-assisted'])
    commit(dir, 'b', ['AAID-Level: human'])

    const md = renderAiUsageMarkdown(buildAiUsageReport(dir, { groupBy: 'month' }), 'acme')
    expect(md).toContain('| Group | Commits | Insertions | Deletions | AI-assisted | Gate pass |')
    expect(md).toContain('50% (1/2)')
  })

  test('the column is omitted in the level view, where it would restate the row', () => {
    commit(dir, 'a', ['AAID-Level: agent-assisted'])

    const md = renderAiUsageMarkdown(buildAiUsageReport(dir, { groupBy: 'level' }), 'acme')
    expect(md).toContain('| Level | Commits | Insertions | Deletions | Gate pass |')
    expect(md).not.toContain('AI-assisted')
  })
})
