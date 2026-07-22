import os from 'os'
import path from 'path'
import fs from 'fs-extra'
import { parseTestPlan, scanSpecTags, readLastRun, computeQaStatus } from '../core/qa-status.js'

function tmpDir(): string {
  return path.join(os.tmpdir(), `aaid-qas-${Date.now()}-${Math.random().toString(36).slice(2)}`)
}

const PLAN = `# STORY-014 — Delete profile · Test Plan

## Test cases
- **TC-1** — Delete own profile (happy) — P1
- **TC-2** — Delete requires confirmation — P1
- **TC-3** — Cannot delete another user's profile — P2

## Traceability
| Acceptance criterion | Covered by |
|---|---|
| AC-1 profile removed | TC-1 |
| AC-2 confirmation shown | TC-2 |
| AC-3 ownership enforced | TC-3 |

## Automation status
_Maintained by /aaid-automate._
`

const SPEC = `import { test, expect } from '@playwright/test'
test('deletes own profile', { tag: ['@STORY-014', '@TC-1', '@P1'] }, async ({ page }) => {})
test('asks for confirmation', { tag: ['@STORY-014', '@TC-2', '@P1'] }, async ({ page }) => {})
`

const LAST_RUN = JSON.stringify({
  suites: [{
    specs: [
      { title: 'deletes own profile', ok: true, tags: ['STORY-014', 'TC-1', 'P1'] },
      { title: 'asks for confirmation', ok: false, tags: ['STORY-014', 'TC-2', 'P1'] },
    ],
  }],
})

describe('qa-status', () => {
  let dir: string
  beforeEach(async () => { dir = tmpDir(); await fs.ensureDir(dir) })
  afterEach(async () => { await fs.remove(dir) })

  test('parseTestPlan extracts TCs, ACs, priorities and traceability', () => {
    const p = parseTestPlan(PLAN)
    expect(p.tcs).toEqual(['TC-1', 'TC-2', 'TC-3'])
    expect(p.acs).toEqual(['AC-1', 'AC-2', 'AC-3'])
    expect(p.priorities['TC-1']).toBe('P1')
    expect(p.priorities['TC-3']).toBe('P2')
    expect(p.acToTc['AC-2']).toEqual(['TC-2'])
  })

  test('scanSpecTags maps story → TC → spec files', async () => {
    const suite = path.join(dir, 'qa-automation')
    await fs.outputFile(path.join(suite, 'tests', 'e2e', 'profile', 'delete-profile.spec.ts'), SPEC)
    const byStory = await scanSpecTags(suite)
    expect(Object.keys(byStory)).toEqual(['STORY-014'])
    expect(Object.keys(byStory['STORY-014']).sort()).toEqual(['TC-1', 'TC-2'])
    expect(byStory['STORY-014']['TC-1'][0].replace(/\\/g, '/')).toContain('profile/delete-profile.spec.ts')
  })

  test('tags in comments do NOT count as automation', async () => {
    const suite = path.join(dir, 'qa-automation')
    const commented = `import { test } from '@playwright/test'
// example convention: tag: ['@STORY-014', '@TC-3', '@P1']
/* also covers @STORY-014 @TC-2 conceptually */
test.skip('placeholder', async () => {})
`
    await fs.outputFile(path.join(suite, 'tests', 'e2e', 'example.spec.ts'), commented)
    const byStory = await scanSpecTags(suite)
    expect(byStory['STORY-014']).toBeUndefined()
  })

  test('readLastRun maps TC tags to pass/fail', async () => {
    const suite = path.join(dir, 'qa-automation')
    await fs.outputFile(path.join(suite, 'reports', 'last-run.json'), LAST_RUN)
    const run = await readLastRun(suite)
    expect(run['TC-1']).toBe('passed')
    expect(run['TC-2']).toBe('failed')
  })

  test('computeQaStatus ties plans + specs + results into per-story status', async () => {
    await fs.outputFile(path.join(dir, 'aaid_artifacts', 'implementation', 'STORY-014', 'test-plan.md'), PLAN)
    const suite = path.join(dir, 'qa-automation')
    await fs.outputFile(path.join(suite, 'tests', 'e2e', 'profile', 'delete-profile.spec.ts'), SPEC)
    await fs.outputFile(path.join(suite, 'reports', 'last-run.json'), LAST_RUN)

    const statuses = await computeQaStatus(dir, suite)
    expect(statuses).toHaveLength(1)
    const s = statuses[0]
    expect(s.storyId).toBe('STORY-014')
    expect(s.tcTotal).toBe(3)
    expect(s.tcAutomated).toBe(2)          // TC-3 not automated
    expect(s.tcFailing).toEqual(['TC-2'])
    expect(s.acTotal).toBe(3)
    expect(s.acCovered).toBe(2)            // AC-3 → TC-3 unautomated
    expect(s.gaps.join(' ')).not.toContain('TC-3 (P1)')  // TC-3 is P2, not a P1 gap
  })

  test('unautomated P1 cases are flagged as gaps', async () => {
    await fs.outputFile(path.join(dir, 'aaid_artifacts', 'implementation', 'STORY-020', 'test-plan.md'), PLAN.replace(/STORY-014/g, 'STORY-020'))
    // no specs at all
    const statuses = await computeQaStatus(dir, path.join(dir, 'qa-automation'))
    const s = statuses[0]
    expect(s.tcAutomated).toBe(0)
    expect(s.gaps.join(' ')).toContain('TC-1 (P1) not automated')
    expect(s.gaps.join(' ')).toContain('TC-2 (P1) not automated')
  })
})
