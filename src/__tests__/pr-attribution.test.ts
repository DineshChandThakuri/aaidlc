import { summarisePr, prLabel, prDataSchema } from '../core/pr/pr-summary.js'
import { renderPrSection, upsertPrSection, parsePrData } from '../core/pr/pr-body.js'
import { comparePageUrl, adapterFor } from '../core/pr/host-adapter.js'
import type { RawCommit } from '../core/git.js'

function commit(over: Partial<RawCommit> = {}): RawCommit {
  return {
    sha: 'abc1234', authorName: 'Dev', authorEmail: 'd@x.com',
    date: '2026-08-19T10:00:00Z', subject: 'feat: thing',
    level: '', agents: '', story: '', gates: '',
    insertions: 10, deletions: 2,
    ...over,
  }
}

describe('summarisePr', () => {
  test('takes the strongest level on the branch, not the most common', () => {
    // One agent-authored commit among mostly-human ones is still an agent-authored
    // branch: a reviewer needs to know an agent wrote part of it.
    const data = summarisePr([
      commit({ level: 'human' }),
      commit({ level: 'human' }),
      commit({ level: 'agent-authored', agents: 'dev' }),
      commit({ level: 'agent-reviewed' }),
    ], '1.14.0')

    expect(data.level).toBe('agent-authored')
    expect(data.commits.byLevel['human']).toBe(2)
    expect(data.commits.byLevel['agent-authored']).toBe(1)
  })

  test('precedence runs authored > assisted > reviewed > human', () => {
    expect(summarisePr([commit({ level: 'agent-assisted' }), commit({ level: 'agent-reviewed' })], 'v').level)
      .toBe('agent-assisted')
    expect(summarisePr([commit({ level: 'agent-reviewed' }), commit({ level: 'human' })], 'v').level)
      .toBe('agent-reviewed')
    expect(summarisePr([commit({ level: 'human' })], 'v').level).toBe('human')
  })

  test('counts unattributed commits separately from human ones', () => {
    const data = summarisePr([
      commit({ level: 'agent-authored' }),
      commit({ level: '' }),
      commit({ level: '' }),
    ], '1.14.0')

    expect(data.commits.total).toBe(3)
    expect(data.commits.attributed).toBe(1)
    expect(data.commits.unattributed).toBe(2)
    expect(data.commits.byLevel['human']).toBeUndefined()
  })

  test('unions agents and stories across commits, sorted and deduplicated', () => {
    const data = summarisePr([
      commit({ level: 'agent-authored', agents: 'qa', story: 'STORY-2' }),
      commit({ level: 'agent-authored', agents: 'dev,qa', story: 'STORY-1' }),
      commit({ level: 'agent-authored', agents: 'dev', story: 'STORY-1' }),
    ], '1.14.0')

    expect(data.agents).toEqual(['dev', 'qa'])
    expect(data.stories).toEqual(['STORY-1', 'STORY-2'])
  })

  test('the newest commit wins per gate — git log is newest-first', () => {
    const data = summarisePr([
      commit({ level: 'agent-authored', gates: 'test-coverage=91' }),
      commit({ level: 'agent-authored', gates: 'test-coverage=70,code-standards=pass' }),
    ], '1.14.0')

    expect(data.gates['test-coverage']).toBe('91')
    expect(data.gates['code-standards']).toBe('pass')
  })

  test('sums churn across the branch', () => {
    const data = summarisePr([
      commit({ insertions: 10, deletions: 2 }),
      commit({ insertions: 5, deletions: 8 }),
    ], '1.14.0')
    expect(data.insertions).toBe(15)
    expect(data.deletions).toBe(10)
  })

  test('an empty branch summarises as human rather than throwing', () => {
    const data = summarisePr([], '1.14.0')
    expect(data.level).toBe('human')
    expect(data.commits.total).toBe(0)
  })

  test('output validates against the canonical schema', () => {
    const data = summarisePr([commit({ level: 'agent-authored', agents: 'dev' })], '1.14.0')
    expect(prDataSchema.safeParse(data).success).toBe(true)
  })
})

describe('renderPrSection', () => {
  const data = summarisePr([
    commit({ level: 'agent-authored', agents: 'dev,qa', story: 'STORY-42', gates: 'code-standards=pass,test-coverage=87' }),
  ], '1.14.0')

  test('states the level with its meaning', () => {
    const section = renderPrSection(data)
    expect(section).toContain('`agent-authored`')
    expect(section).toContain('an aaid agent produced the code')
  })

  test('renders gate verdicts as marks and metrics as numbers', () => {
    const section = renderPrSection(data)
    expect(section).toContain('code-standards ✓')
    expect(section).toContain('test-coverage 87')
  })

  test('embeds a data block that round-trips', () => {
    const parsed = parsePrData(renderPrSection(data))
    expect(parsed).not.toBeNull()
    expect(parsed?.level).toBe('agent-authored')
    expect(parsed?.agents).toEqual(['dev', 'qa'])
    expect(parsed?.stories).toEqual(['STORY-42'])
  })

  test('flags unattributed commits in the body', () => {
    const mixed = summarisePr([commit({ level: 'agent-authored' }), commit({ level: '' })], '1.14.0')
    expect(renderPrSection(mixed)).toContain('carry no attribution')
  })

  test('says nothing about unattributed commits when there are none', () => {
    expect(renderPrSection(data)).not.toContain('carry no attribution')
  })
})

describe('upsertPrSection', () => {
  const first = summarisePr([commit({ level: 'human' })], '1.14.0')
  const second = summarisePr([
    commit({ level: 'agent-authored', agents: 'dev' }),
    commit({ level: 'human' }),
  ], '1.14.0')

  test('appends below an author-written description', () => {
    const body = upsertPrSection('## Changes\n\n- did a thing', first)
    expect(body.startsWith('## Changes')).toBe(true)
    expect(body).toContain('AAID assistance')
  })

  test('replaces rather than stacks on re-run', () => {
    const once = upsertPrSection('## Changes\n\n- a', first)
    const twice = upsertPrSection(once, second)

    expect(twice.match(/AAID assistance/g)).toHaveLength(1)
    expect(twice.match(/aaid-pr-data/g)).toHaveLength(1)
    expect(parsePrData(twice)?.level).toBe('agent-authored')
    expect(twice).toContain('## Changes')
  })

  test('handles an empty description', () => {
    expect(upsertPrSection('', first)).toContain('AAID assistance')
  })

  test('survives a hand-edited body whose data block was deleted', () => {
    const once = upsertPrSection('## Changes\n\n- a', first)
    const mangled = once.replace(/<!-- aaid-pr-data[\s\S]*?-->/, '')
    const again = upsertPrSection(mangled, second)
    expect(again.match(/aaid-pr-data/g)).toHaveLength(1)
  })
})

describe('parsePrData', () => {
  test('returns null when there is no block', () => {
    expect(parsePrData('just a description')).toBeNull()
  })

  test('returns null on an unparseable block rather than throwing', () => {
    expect(parsePrData('<!-- aaid-pr-data\n  : : not yaml : :\n-->')).toBeNull()
  })

  test('returns null when the block does not match the schema', () => {
    expect(parsePrData('<!-- aaid-pr-data\nlevel: not-a-level\n-->')).toBeNull()
  })
})

describe('host adapters', () => {
  test.each([
    ['github', 'pull request', true],
    ['gitlab', 'merge request', true],
    ['azure', 'pull request', true],
    ['bitbucket', 'pull request', false],
  ] as const)('%s uses the right noun and label support', (host, noun, labels) => {
    const adapter = adapterFor(host)
    expect(adapter?.requestNoun).toBe(noun)
    expect(adapter?.supportsLabels).toBe(labels)
  })

  test('an unknown host has no adapter', () => {
    expect(adapterFor('unknown')).toBeNull()
  })

  test('bitbucket is never reported as available — it has no CLI', () => {
    expect(adapterFor('bitbucket')?.isAvailable()).toBe(false)
  })

  test.each([
    ['github', 'https://github.com/acme/portal/compare/main...feat?expand=1'],
    ['gitlab', 'https://github.com/acme/portal/-/merge_requests/new?merge_request[source_branch]=feat&merge_request[target_branch]=main'],
    ['azure', 'https://github.com/acme/portal/pullrequestcreate?sourceRef=feat&targetRef=main'],
    ['bitbucket', 'https://github.com/acme/portal/pull-requests/new?source=feat&dest=main'],
  ] as const)('builds a create-request URL for %s', (host, expected) => {
    expect(comparePageUrl(host, 'https://github.com/acme/portal', 'main', 'feat')).toBe(expected)
  })

  test('no URL for an unrecognised host', () => {
    expect(comparePageUrl('unknown', 'https://x/y', 'main', 'feat')).toBeNull()
  })
})

describe('prLabel', () => {
  test('namespaces the level so it cannot collide with existing labels', () => {
    expect(prLabel('agent-authored')).toBe('aaid:agent-authored')
    expect(prLabel('human')).toBe('aaid:human')
  })
})
