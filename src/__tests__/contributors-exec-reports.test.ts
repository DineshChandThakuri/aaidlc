import os from 'os'
import path from 'path'
import fs from 'fs-extra'
import { execFileSync } from 'node:child_process'
import { buildContributorsReport, renderContributorsMarkdown } from '../core/reports/contributors.report.js'
import { buildExecReport, renderExecMarkdown } from '../core/reports/exec.report.js'
import type { AaidState } from '../core/state-coordinator.js'

function tmpRepo(): string {
  return path.join(os.tmpdir(), `aaid-contrib-${Date.now()}-${Math.random().toString(36).slice(2)}`)
}

function git(args: string[], cwd: string): void {
  execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
}

let counter = 0
function commit(cwd: string, subject: string, trailers: string[] = [], author?: { name: string; email: string }): void {
  counter++
  fs.writeFileSync(path.join(cwd, `f-${counter}.txt`), `${counter}\n`)
  git(['add', '-A'], cwd)
  const message = trailers.length > 0 ? `${subject}\n\n${trailers.join('\n')}` : subject
  const args = ['commit', '-m', message]
  if (author) args.push(`--author=${author.name} <${author.email}>`)
  git(args, cwd)
}

describe('buildContributorsReport', () => {
  let dir: string

  beforeEach(async () => {
    dir = tmpRepo()
    await fs.ensureDir(dir)
    git(['init', '-q', '.'], dir)
    git(['config', 'user.email', 'base@example.com'], dir)
    git(['config', 'user.name', 'Base'], dir)
  })

  afterEach(async () => { await fs.remove(dir) })

  test('aggregate collapses everyone into one row but still counts them', () => {
    commit(dir, 'a', ['AAID-Level: agent-authored'], { name: 'Alice', email: 'a@x.com' })
    commit(dir, 'b', ['AAID-Level: human'], { name: 'Bob', email: 'b@x.com' })

    const report = buildContributorsReport(dir, { identity: 'aggregate' })

    expect(report.rows).toHaveLength(1)
    expect(report.rows[0].key).toBe('all contributors')
    expect(report.rows[0].commits).toBe(2)
    // Team shape is not a per-person metric, so the count is safe to report.
    expect(report.contributorCount).toBe(2)
  })

  test('pseudonymous splits per person without exposing identity', () => {
    commit(dir, 'a', ['AAID-Level: agent-authored'], { name: 'Alice', email: 'a@x.com' })
    commit(dir, 'b', ['AAID-Level: human'], { name: 'Bob', email: 'b@x.com' })

    const report = buildContributorsReport(dir, { identity: 'pseudonymous' })

    expect(report.rows).toHaveLength(2)
    for (const row of report.rows) {
      expect(row.key).toMatch(/^contributor-[0-9a-f]{6}$/)
      expect(row.key).not.toMatch(/alice|bob|@x\.com/i)
    }
  })

  test('named uses real names', () => {
    commit(dir, 'a', [], { name: 'Alice', email: 'a@x.com' })
    const report = buildContributorsReport(dir, { identity: 'named' })
    expect(report.rows[0].key).toBe('Alice')
  })

  test('counts assisted commits per contributor', () => {
    commit(dir, 'a', ['AAID-Level: agent-authored'], { name: 'Alice', email: 'a@x.com' })
    commit(dir, 'b', ['AAID-Level: human'], { name: 'Alice', email: 'a@x.com' })

    const report = buildContributorsReport(dir, { identity: 'named' })
    expect(report.rows[0].commits).toBe(2)
    expect(report.rows[0].assistedCommits).toBe(1)
  })

  test('tracks the active window per contributor', () => {
    commit(dir, 'a', [], { name: 'Alice', email: 'a@x.com' })
    commit(dir, 'b', [], { name: 'Alice', email: 'a@x.com' })

    const row = buildContributorsReport(dir, { identity: 'named' }).rows[0]
    expect(row.firstCommit <= row.lastCommit).toBe(true)
  })

  test('handles an empty repository', () => {
    const report = buildContributorsReport(dir)
    expect(report.totalCommits).toBe(0)
    expect(report.rows).toEqual([])
  })

  test('markdown carries the caveat matching the identity mode', () => {
    commit(dir, 'a', [], { name: 'Alice', email: 'a@x.com' })

    expect(renderContributorsMarkdown(buildContributorsReport(dir, { identity: 'aggregate' }), 'acme'))
      .toContain('Per-person rows require')
    expect(renderContributorsMarkdown(buildContributorsReport(dir, { identity: 'pseudonymous' }), 'acme'))
      .toContain('carry no personal data')
    expect(renderContributorsMarkdown(buildContributorsReport(dir, { identity: 'named' }), 'acme'))
      .toContain('performance assessment')
  })

  test('named mode warns against using it for performance assessment', () => {
    commit(dir, 'a', [], { name: 'Alice', email: 'a@x.com' })
    const md = renderContributorsMarkdown(buildContributorsReport(dir, { identity: 'named' }), 'acme')
    expect(md).toContain('poor proxies')
    expect(md).toContain('GDPR')
  })
})

describe('buildExecReport', () => {
  function state(over: Partial<AaidState> = {}): AaidState {
    return {
      sdlc: {
        phase: null, history: [],
        gates: {
          lastRun: { 'code-standards': '2026-08-01T00:00:00Z' },
          results: { 'code-standards': { gate: 'code-standards', passed: false, timestamp: '2026-08-01T00:00:00Z' } as never },
        },
      },
      tracking: {
        project: 'acme', lastUpdated: '2026-08-01T00:00:00Z', currentSprintId: null,
        epics: [], stories: [], sprints: [], deferred: [],
        progress: { overall: 0, currentSprint: 0, byEpic: {} },
      },
      gate_bypasses: [
        { gate: 'security-scan', reason: 'waiver', bypassedAt: '2026-08-01T00:00:00Z', expiresAt: '2099-01-01T00:00:00Z' },
      ],
      ...over,
    } as AaidState
  }

  const opts = { projectName: 'acme', isRepo: false }

  test('reports an active bypass as a risk', () => {
    const report = buildExecReport(state(), process.cwd(), opts)
    expect(report.gates.activeBypasses).toBe(1)
    expect(report.risks.join(' ')).toContain('bypass')
  })

  test('reports a failing gate as a risk', () => {
    expect(buildExecReport(state(), process.cwd(), opts).risks.join(' ')).toContain('failing')
  })

  test('states no risks rather than inventing them', () => {
    const clean = state({
      sdlc: { phase: null, history: [], gates: { lastRun: {}, results: {} } },
      gate_bypasses: [],
    })
    const report = buildExecReport(clean, process.cwd(), opts)
    expect(report.risks).toEqual([])
    expect(renderExecMarkdown(report)).toContain('None identified from the recorded data')
  })

  test('flags unestimated stories as understating scope', () => {
    const withUnestimated = state({
      tracking: {
        ...state().tracking,
        stories: [{
          id: 'S-1', epicId: 'E-01', title: 't', asA: 'u', iWant: 'x', soThat: 'y',
          acceptanceCriteria: [], status: 'backlog',
          createdAt: '2026-07-01T00:00:00Z', updatedAt: '2026-07-01T00:00:00Z',
        }],
      } as AaidState['tracking'],
    })
    expect(buildExecReport(withUnestimated, process.cwd(), opts).risks.join(' '))
      .toContain('no estimate')
  })

  test('marks velocity provisional when there are too few sprints', () => {
    const withSprints = state({
      tracking: {
        ...state().tracking,
        sprints: [{
          id: 'SPR-01', number: 1, goal: 'g', startDate: '2026-07-01', endDate: '2026-07-14',
          committedStoryIds: [], status: 'completed', createdAt: '2026-07-01T00:00:00Z', velocity: 5,
        }],
      } as AaidState['tracking'],
    })
    const report = buildExecReport(withSprints, process.cwd(), opts)
    expect(report.velocity.meaningful).toBe(false)
    expect(renderExecMarkdown(report)).toContain('provisional')
  })

  // Changed in 2.1.1. Omitting the section made "not measurable from here" look
  // like "no AI was used" — on the one page that goes to a steering meeting.
  test('states that AI assistance was not measured rather than omitting the section', () => {
    const report = buildExecReport(state(), process.cwd(), opts)
    expect(report.ai.available).toBe(false)

    const md = renderExecMarkdown(report)
    expect(md).toContain('## AI assistance')
    expect(md).toContain('Not measured')
    expect(md).toContain('reflects no data rather than no AI use')
    // The polyrepo case is the one that hits this, so it names the way out.
    expect(md).toContain('cd <service>')
  })

  test('a measurement gap is not listed as a project risk', () => {
    const report = buildExecReport(state(), process.cwd(), opts)
    expect(report.risks.join(' ')).not.toContain('could not be derived')
  })

  test('markdown states that attribution is not assurance', () => {
    expect(renderExecMarkdown(buildExecReport(state(), process.cwd(), opts)))
      .toContain('rather than assurance')
  })

  test('handles no state at all', () => {
    const report = buildExecReport(null, process.cwd(), opts)
    expect(report.scope.stories).toBe(0)
    expect(report.sprint).toBeNull()
  })
})
