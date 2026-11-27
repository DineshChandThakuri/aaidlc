import {
  buildSprintReport, renderSprintMarkdown,
  buildBacklogReport, renderBacklogMarkdown,
  buildVelocityReport, renderVelocityMarkdown,
  buildFlowReport, renderFlowMarkdown,
  VELOCITY_MIN_SPRINTS,
} from '../core/reports/tracking.reports.js'
import type { AaidState } from '../core/state-coordinator.js'
import type { Story, Sprint, Epic, ItemStatus } from '../types/artifact.types.js'

function story(over: Partial<Story> & { id: string }): Story {
  return {
    epicId: 'E-01', title: `Story ${over.id}`, asA: 'u', iWant: 'x', soThat: 'y',
    acceptanceCriteria: [], status: 'backlog' as ItemStatus,
    createdAt: '2026-07-01T00:00:00Z', updatedAt: '2026-07-01T00:00:00Z',
    ...over,
  } as Story
}

function sprint(over: Partial<Sprint> & { id: string; number: number }): Sprint {
  return {
    goal: 'goal', startDate: '2026-07-01', endDate: '2026-07-14',
    committedStoryIds: [], status: 'active', createdAt: '2026-07-01T00:00:00Z',
    ...over,
  } as Sprint
}

function epic(id: string, storyIds: string[]): Epic {
  return {
    id, title: `Epic ${id}`, description: '', status: 'in-progress', storyIds,
    createdAt: '2026-07-01T00:00:00Z', updatedAt: '2026-07-01T00:00:00Z',
  }
}

function state(tracking: Partial<AaidState['tracking']>): AaidState {
  return {
    sdlc: { phase: null, history: [], gates: { lastRun: {}, results: {} } },
    tracking: {
      project: 'acme', lastUpdated: '2026-08-01T00:00:00Z', currentSprintId: null,
      epics: [], stories: [], sprints: [], deferred: [],
      progress: { overall: 0, currentSprint: 0, byEpic: {} },
      ...tracking,
    },
    gate_bypasses: [],
  } as AaidState
}

describe('buildSprintReport', () => {
  test('picks the sprint named by currentSprintId', () => {
    const report = buildSprintReport(state({
      currentSprintId: 'SPR-02',
      sprints: [sprint({ id: 'SPR-01', number: 1 }), sprint({ id: 'SPR-02', number: 2 })],
    }))
    expect(report.sprint?.id).toBe('SPR-02')
  })

  test('falls back to the active sprint when currentSprintId is unset', () => {
    const report = buildSprintReport(state({
      sprints: [
        sprint({ id: 'SPR-01', number: 1, status: 'completed' }),
        sprint({ id: 'SPR-02', number: 2, status: 'active' }),
      ],
    }))
    expect(report.sprint?.id).toBe('SPR-02')
  })

  test('counts points done against total, ignoring unestimated stories', () => {
    const report = buildSprintReport(state({
      currentSprintId: 'SPR-01',
      sprints: [sprint({ id: 'SPR-01', number: 1, committedStoryIds: ['S-1', 'S-2', 'S-3'] })],
      stories: [
        story({ id: 'S-1', status: 'done', storyPoints: 5 }),
        story({ id: 'S-2', status: 'in-progress', storyPoints: 3 }),
        story({ id: 'S-3', status: 'backlog' }),   // unestimated
      ],
    }))
    expect(report.pointsDone).toBe(5)
    expect(report.pointsTotal).toBe(8)
    expect(report.stories).toHaveLength(3)
  })

  test('collects blocked stories', () => {
    const report = buildSprintReport(state({
      currentSprintId: 'SPR-01',
      sprints: [sprint({ id: 'SPR-01', number: 1, committedStoryIds: ['S-1'] })],
      stories: [story({ id: 'S-1', status: 'blocked', blockedReason: 'waiting on client' })],
    }))
    expect(report.blocked).toHaveLength(1)
    expect(report.blocked[0].blockedReason).toBe('waiting on client')
  })

  test('lists available sprints when none is active', () => {
    const report = buildSprintReport(state({
      sprints: [sprint({ id: 'SPR-01', number: 1, status: 'completed' })],
    }))
    expect(report.sprint).toBeNull()
    expect(report.available).toEqual(['SPR-01'])
  })

  test('handles no state at all', () => {
    const report = buildSprintReport(null)
    expect(report.sprint).toBeNull()
    expect(report.available).toEqual([])
  })

  test('markdown points at how to plan one when there are no sprints', () => {
    const md = renderSprintMarkdown(buildSprintReport(null), 'acme')
    expect(md).toContain('No active sprint')
    expect(md).toContain('aaid sprint plan')
  })

  test('markdown offers --sprint when past sprints exist', () => {
    const report = buildSprintReport(state({
      sprints: [sprint({ id: 'SPR-01', number: 1, status: 'completed' })],
    }))
    expect(renderSprintMarkdown(report, 'acme')).toContain('--sprint <id>')
  })
})

describe('buildBacklogReport', () => {
  const populated = state({
    epics: [epic('E-01', ['S-1', 'S-2']), epic('E-02', ['S-3'])],
    stories: [
      story({ id: 'S-1', epicId: 'E-01', status: 'done', storyPoints: 5 }),
      story({ id: 'S-2', epicId: 'E-01', status: 'backlog', storyPoints: 3 }),
      story({ id: 'S-3', epicId: 'E-02', status: 'backlog' }),
      story({ id: 'S-9', epicId: 'E-99', status: 'backlog', storyPoints: 2 }),
    ],
  })

  test('groups stories under their epic', () => {
    const report = buildBacklogReport(populated)
    expect(report.epics).toHaveLength(2)
    expect(report.epics[0].stories.map(s => s.id)).toEqual(['S-1', 'S-2'])
    expect(report.epics[0].pointsTotal).toBe(8)
    expect(report.epics[0].pointsDone).toBe(5)
  })

  test('surfaces stories whose epic does not exist', () => {
    expect(buildBacklogReport(populated).orphans.map(s => s.id)).toEqual(['S-9'])
  })

  test('flags open stories with no estimate', () => {
    expect(buildBacklogReport(populated).unestimated.map(s => s.id)).toEqual(['S-3'])
  })

  test('does not flag completed stories as unestimated', () => {
    const report = buildBacklogReport(state({
      stories: [story({ id: 'S-1', status: 'done' })],
    }))
    expect(report.unestimated).toEqual([])
  })

  test('markdown explains that unestimated work is excluded from totals', () => {
    const md = renderBacklogMarkdown(buildBacklogReport(populated), 'acme')
    expect(md).toContain('no point estimate')
    expect(md).toContain('absent from every points total')
  })

  test('markdown says how to generate a backlog when empty', () => {
    const md = renderBacklogMarkdown(buildBacklogReport(null), 'acme')
    expect(md).toContain('No stories tracked yet')
    expect(md).toContain('aaid run pm --task backlog')
  })
})

describe('buildVelocityReport', () => {
  function completed(n: number): AaidState {
    return state({
      sprints: Array.from({ length: n }, (_, i) =>
        sprint({ id: `SPR-0${i + 1}`, number: i + 1, status: 'completed', velocity: 5 + i })
      ),
    })
  }

  test('uses the velocity recorded at completion', () => {
    const report = buildVelocityReport(completed(3))
    expect(report.sprints.map(s => s.velocity)).toEqual([5, 6, 7])
    expect(report.average).toBe(6)
  })

  test('falls back to summing done points when velocity was not recorded', () => {
    const report = buildVelocityReport(state({
      sprints: [sprint({ id: 'SPR-01', number: 1, status: 'completed', committedStoryIds: ['S-1', 'S-2'] })],
      stories: [
        story({ id: 'S-1', status: 'done', storyPoints: 5 }),
        story({ id: 'S-2', status: 'in-progress', storyPoints: 3 }),
      ],
    }))
    expect(report.sprints[0].velocity).toBe(5)
  })

  test('ignores sprints that are not completed', () => {
    const report = buildVelocityReport(state({
      sprints: [
        sprint({ id: 'SPR-01', number: 1, status: 'completed', velocity: 5 }),
        sprint({ id: 'SPR-02', number: 2, status: 'active' }),
      ],
    }))
    expect(report.sprints).toHaveLength(1)
  })

  test(`is not meaningful below ${VELOCITY_MIN_SPRINTS} sprints`, () => {
    expect(buildVelocityReport(completed(1)).meaningful).toBe(false)
    expect(buildVelocityReport(completed(2)).meaningful).toBe(false)
    expect(buildVelocityReport(completed(VELOCITY_MIN_SPRINTS)).meaningful).toBe(true)
  })

  test('computes no trend below four sprints', () => {
    expect(buildVelocityReport(completed(3)).trend).toBeNull()
    expect(buildVelocityReport(completed(4)).trend).not.toBeNull()
  })

  test('markdown refuses to imply a forecast from too few sprints', () => {
    const md = renderVelocityMarkdown(buildVelocityReport(completed(2)), 'acme')
    expect(md).toContain('not enough to read a trend')
    expect(md).toContain('history, not a forecast')
    expect(md).not.toContain('**Trend:**')
  })

  test('markdown reports a trend once there is enough data', () => {
    expect(renderVelocityMarkdown(buildVelocityReport(completed(5)), 'acme')).toContain('**Trend:**')
  })

  test('handles no completed sprints', () => {
    const report = buildVelocityReport(state({}))
    expect(report.average).toBeNull()
    expect(renderVelocityMarkdown(report, 'acme')).toContain('No completed sprints yet')
  })
})

describe('buildFlowReport', () => {
  const flowState = state({
    stories: [
      story({ id: 'S-1', status: 'done', createdAt: '2026-07-01T00:00:00Z', completedAt: '2026-07-03T00:00:00Z', storyPoints: 2 }),
      story({ id: 'S-2', status: 'done', createdAt: '2026-07-01T00:00:00Z', completedAt: '2026-07-11T00:00:00Z', storyPoints: 5 }),
      story({ id: 'S-3', status: 'done', createdAt: '2026-07-01T00:00:00Z', completedAt: '2026-07-21T00:00:00Z', storyPoints: 8 }),
      story({ id: 'S-4', status: 'in-progress', createdAt: '2026-07-05T00:00:00Z' }),
      story({ id: 'S-5', status: 'blocked', createdAt: '2026-06-01T00:00:00Z' }),
    ],
  })

  test('computes cycle time from created to completed', () => {
    const report = buildFlowReport(flowState)
    expect(report.completed.map(c => c.days)).toEqual([2, 10, 20])
    expect(report.median).toBe(10)
  })

  test('reports the 85th percentile, which is what can be committed to', () => {
    expect(buildFlowReport(flowState).p85).toBe(20)
  })

  test('lists in-flight work oldest first', () => {
    const report = buildFlowReport(flowState)
    expect(report.inFlight.map(s => s.id)).toEqual(['S-5', 'S-4'])
  })

  test('excludes done stories that have no completedAt', () => {
    const report = buildFlowReport(state({
      stories: [story({ id: 'S-1', status: 'done' })],
    }))
    expect(report.completed).toEqual([])
    expect(report.median).toBeNull()
  })

  test('markdown flags a small sample rather than presenting it as solid', () => {
    const md = renderFlowMarkdown(buildFlowReport(flowState), 'acme')
    expect(md).toContain('indicative')
  })

  test('markdown explains why the 85th percentile is the number to use', () => {
    expect(renderFlowMarkdown(buildFlowReport(flowState), 'acme'))
      .toContain('honest number for a commitment')
  })

  test('handles a project with no completed stories', () => {
    const md = renderFlowMarkdown(buildFlowReport(null), 'acme')
    expect(md).toContain('cannot be computed yet')
  })
})
