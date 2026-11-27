import {
  detectAttribution,
  buildTrailers,
  appendTrailers,
  hasAttribution,
  parseLevel,
} from '../core/attribution.js'
import type { AaidState } from '../core/state-coordinator.js'
import type { PhaseResult } from '../types/agent.types.js'

const HEAD = '2026-08-01T10:00:00.000Z'
const AFTER = '2026-08-01T11:00:00.000Z'
const BEFORE = '2026-07-01T10:00:00.000Z'

function entry(over: Partial<PhaseResult> = {}): PhaseResult {
  return {
    phase: 'development',
    agent: 'dev',
    completedAt: AFTER,
    output: { agent: 'dev', content: '', sections: {} },
    gateResults: [],
    ...over,
  } as PhaseResult
}

function state(over: Partial<AaidState['sdlc']> = {}): AaidState {
  return {
    sdlc: { phase: 'development', history: [], gates: { lastRun: {}, results: {} }, ...over },
    tracking: {} as AaidState['tracking'],
    gate_bypasses: [],
  } as AaidState
}

describe('detectAttribution — level', () => {
  test('agent-authored when a run since HEAD produced a staged file', () => {
    const s = state({ history: [entry({ filesTouched: ['src/a.ts'], storyId: 'STORY-1' })] })
    const attr = detectAttribution({
      state: s, stagedPaths: ['src/a.ts'], headCommitDate: HEAD, version: '1.13.0',
    })
    expect(attr.level).toBe('agent-authored')
    expect(attr.agents).toEqual(['dev'])
    expect(attr.storyId).toBe('STORY-1')
  })

  test('not agent-authored when the agent touched different files', () => {
    const s = state({ history: [entry({ filesTouched: ['src/other.ts'] })] })
    const attr = detectAttribution({
      state: s, stagedPaths: ['src/a.ts'], headCommitDate: HEAD, version: '1.13.0',
    })
    expect(attr.level).toBe('human')
  })

  test('ignores agent runs that predate HEAD — they are already committed', () => {
    const s = state({ history: [entry({ completedAt: BEFORE, filesTouched: ['src/a.ts'] })] })
    const attr = detectAttribution({
      state: s, stagedPaths: ['src/a.ts'], headCommitDate: HEAD, version: '1.13.0',
    })
    expect(attr.level).toBe('human')
  })

  test('agent-reviewed when only gates ran', () => {
    const s = state({
      gates: {
        lastRun: { 'code-standards': AFTER },
        results: { 'code-standards': { gate: 'code-standards', passed: true, timestamp: AFTER } as never },
      },
    })
    const attr = detectAttribution({
      state: s, stagedPaths: ['src/a.ts'], headCommitDate: HEAD, version: '1.13.0',
    })
    expect(attr.level).toBe('agent-reviewed')
    expect(attr.agents).toEqual([])
    expect(attr.gates).toEqual({ 'code-standards': 'pass' })
  })

  test('human when aaid is present but nothing ran', () => {
    const attr = detectAttribution({
      state: state(), stagedPaths: ['src/a.ts'], headCommitDate: HEAD, version: '1.13.0',
    })
    expect(attr.level).toBe('human')
  })

  test('human when there is no state at all', () => {
    const attr = detectAttribution({
      state: null, stagedPaths: ['src/a.ts'], version: '1.13.0',
    })
    expect(attr.level).toBe('human')
  })

  test('a declared level wins — chat mode cannot be inferred', () => {
    const attr = detectAttribution({
      state: state(), stagedPaths: ['src/a.ts'], headCommitDate: HEAD,
      version: '1.13.0', declaredLevel: 'agent-assisted',
    })
    expect(attr.level).toBe('agent-assisted')
  })

  test('collects every contributing agent, deduplicated and sorted', () => {
    const s = state({
      history: [
        entry({ agent: 'qa', filesTouched: ['src/a.spec.ts'] }),
        entry({ agent: 'dev', filesTouched: ['src/a.ts'] }),
        entry({ agent: 'dev', filesTouched: ['src/b.ts'] }),
      ],
    })
    const attr = detectAttribution({
      state: s, stagedPaths: ['src/a.ts', 'src/b.ts', 'src/a.spec.ts'],
      headCommitDate: HEAD, version: '1.13.0',
    })
    expect(attr.agents).toEqual(['dev', 'qa'])
  })

  test('entries with no filesTouched fall back to the time window', () => {
    // Pre-1.13.0 history has no file list; time-window matching is all there is.
    const s = state({ history: [entry({ filesTouched: undefined })] })
    const attr = detectAttribution({
      state: s, stagedPaths: ['src/a.ts'], headCommitDate: HEAD, version: '1.13.0',
    })
    expect(attr.level).toBe('agent-authored')
  })

  test('matches an absolute recorded path against a repo-relative staged path', () => {
    const s = state({ history: [entry({ filesTouched: ['D:/proj/src/a.ts'] })] })
    const attr = detectAttribution({
      state: s, stagedPaths: ['src/a.ts'], headCommitDate: HEAD, version: '1.13.0',
    })
    expect(attr.level).toBe('agent-authored')
  })

  test('keeps a numeric gate metric rather than flattening it to pass', () => {
    const s = state({
      gates: {
        lastRun: { 'test-coverage': AFTER },
        results: {
          'test-coverage': { gate: 'test-coverage', passed: true, timestamp: AFTER, coverage: 87.4 } as never,
        },
      },
    })
    const attr = detectAttribution({
      state: s, stagedPaths: ['src/a.ts'], headCommitDate: HEAD, version: '1.13.0',
    })
    expect(attr.gates['test-coverage']).toBe('87')
  })
})

describe('buildTrailers', () => {
  test('emits the full set for authored work', () => {
    const trailers = buildTrailers({
      level: 'agent-authored', agents: ['dev', 'qa'], storyId: 'STORY-42',
      gates: { 'code-standards': 'pass', 'test-coverage': '87' }, version: '1.13.0',
    })
    expect(trailers).toContain('AAID-Level: agent-authored')
    expect(trailers).toContain('AAID-Agents: dev,qa')
    expect(trailers).toContain('AAID-Story: STORY-42')
    expect(trailers).toContain('AAID-Gates: code-standards=pass,test-coverage=87')
    expect(trailers).toContain('AAID-Version: 1.13.0')
  })

  test('co-authors only authored work, one line per agent', () => {
    const authored = buildTrailers({
      level: 'agent-authored', agents: ['dev', 'qa'], gates: {}, version: '1.13.0',
    })
    expect(authored.filter(t => t.startsWith('Co-Authored-By:'))).toHaveLength(2)

    const reviewed = buildTrailers({
      level: 'agent-reviewed', agents: [], gates: { g: 'pass' }, version: '1.13.0',
    })
    expect(reviewed.some(t => t.startsWith('Co-Authored-By:'))).toBe(false)
  })

  test('coauthor:false suppresses the co-author lines', () => {
    const trailers = buildTrailers(
      { level: 'agent-authored', agents: ['dev'], gates: {}, version: '1.13.0' },
      { coauthor: false }
    )
    expect(trailers.some(t => t.startsWith('Co-Authored-By:'))).toBe(false)
  })

  test('a human commit still carries a level — silence would be ambiguous', () => {
    const trailers = buildTrailers({ level: 'human', agents: [], gates: {}, version: '1.13.0' })
    expect(trailers).toContain('AAID-Level: human')
  })

  test('gates are sorted so the trailer is stable across runs', () => {
    const trailers = buildTrailers({
      level: 'human', agents: [], gates: { zulu: 'pass', alpha: 'fail' }, version: '1.13.0',
    })
    expect(trailers).toContain('AAID-Gates: alpha=fail,zulu=pass')
  })
})

describe('appendTrailers', () => {
  const trailers = ['AAID-Level: human', 'AAID-Version: 1.13.0']

  test('separates the trailer block from the body with one blank line', () => {
    expect(appendTrailers('feat: thing', trailers)).toBe(
      'feat: thing\n\nAAID-Level: human\nAAID-Version: 1.13.0'
    )
  })

  test('is idempotent — an amend or second hook run adds nothing', () => {
    const once = appendTrailers('feat: thing', trailers)
    expect(appendTrailers(once, trailers)).toBe(once)
  })

  test('inserts above git comments rather than after them', () => {
    const msg = 'feat: thing\n\n# Please enter a commit message.\n# On branch main\n'
    const out = appendTrailers(msg, trailers)
    expect(out.indexOf('AAID-Level')).toBeLessThan(out.indexOf('# Please enter'))
  })

  test('stays out of the verbose diff below the scissors line', () => {
    const msg = [
      'feat: thing',
      '',
      '# ------------------------ >8 ------------------------',
      '# Do not modify or remove the line above.',
      'diff --git a/src/a.ts b/src/a.ts',
      '+const x = 1',
    ].join('\n')
    const out = appendTrailers(msg, trailers)
    expect(out.indexOf('AAID-Level')).toBeLessThan(out.indexOf('>8'))
    expect(out.indexOf('AAID-Level')).toBeLessThan(out.indexOf('diff --git'))
  })

  test('leaves a comment-only buffer alone so git still aborts the commit', () => {
    const msg = '\n# Please enter a commit message.\n# Aborting commit.\n'
    expect(appendTrailers(msg, trailers)).toBe(msg)
  })

  test('no trailers means no change', () => {
    expect(appendTrailers('feat: thing', [])).toBe('feat: thing')
  })

  test('preserves a multi-paragraph body', () => {
    const msg = 'feat: thing\n\nWhy this matters.\n\nMore detail.'
    const out = appendTrailers(msg, trailers)
    expect(out.startsWith(msg)).toBe(true)
    expect(out).toContain('AAID-Level: human')
  })
})

describe('hasAttribution / parseLevel', () => {
  test('detects an existing level trailer regardless of case', () => {
    expect(hasAttribution('x\n\nAAID-Level: human')).toBe(true)
    expect(hasAttribution('x\n\naaid-level: human')).toBe(true)
    expect(hasAttribution('x\n\nAAID-Version: 1.13.0')).toBe(false)
    expect(hasAttribution('plain message')).toBe(false)
  })

  test('parses known levels and rejects anything else', () => {
    expect(parseLevel('agent-authored')).toBe('agent-authored')
    expect(parseLevel('  AGENT-ASSISTED  ')).toBe('agent-assisted')
    expect(parseLevel('ai-assisted')).toBeUndefined()
    expect(parseLevel('')).toBeUndefined()
  })
})
