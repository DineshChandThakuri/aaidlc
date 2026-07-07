import os from 'os'
import path from 'path'
import fs from 'fs-extra'
import { checkReviewGate } from '../core/review-gate.js'
import type { AaidConfig } from '../types/config.types.js'
import type { StateCoordinator } from '../core/state-coordinator.js'

function tmpDir(): string {
  return path.join(os.tmpdir(), `aaid-gate-${Date.now()}-${Math.random().toString(36).slice(2)}`)
}

function cfg(adversarial: unknown): AaidConfig {
  return { gates: { adversarial_review: adversarial } } as unknown as AaidConfig
}
function coord(bypasses: Array<{ gate: string }> = []): StateCoordinator {
  return { getActiveBypasses: () => bypasses } as unknown as StateCoordinator
}
async function writeReview(dir: string, artifact: string, frontmatter: string): Promise<void> {
  const p = path.join(dir, 'aaid_artifacts', 'planning', artifact, 'review.md')
  await fs.ensureDir(path.dirname(p))
  await fs.writeFile(p, frontmatter, 'utf8')
}

describe('review-gate', () => {
  let dir: string
  beforeEach(async () => { dir = tmpDir(); await fs.ensureDir(dir) })
  afterEach(async () => { await fs.remove(dir) })

  test('advisory (blocking:false) never blocks, even on a failing review', async () => {
    await writeReview(dir, 'architecture', '---\nverdict: NOT_READY\ncritical: 2\n---\n')
    const r = await checkReviewGate(dir, cfg({ enabled: true, blocking: false, block_on: ['critical'] }), coord())
    expect(r.blocked).toBe(false)
  })

  test('blocking + a critical finding blocks', async () => {
    await writeReview(dir, 'architecture', '---\nverdict: NOT_READY\ncritical: 1\nhigh: 0\n---\n')
    const r = await checkReviewGate(dir, cfg({ enabled: true, blocking: true, block_on: ['critical'] }), coord())
    expect(r.blocked).toBe(true)
    expect(r.messages.join(' ')).toContain('architecture')
  })

  test('blocking + a clean review passes', async () => {
    await writeReview(dir, 'architecture', '---\nverdict: READY\ncritical: 0\nhigh: 0\n---\n')
    const r = await checkReviewGate(dir, cfg({ enabled: true, blocking: true, block_on: ['critical'] }), coord())
    expect(r.blocked).toBe(false)
  })

  test('an active bypass overrides blocking', async () => {
    await writeReview(dir, 'architecture', '---\nverdict: NOT_READY\ncritical: 3\n---\n')
    const r = await checkReviewGate(dir, cfg({ enabled: true, blocking: true, block_on: ['critical'] }), coord([{ gate: 'adversarial-review' }]))
    expect(r.blocked).toBe(false)
  })

  test('no review files means nothing to block on', async () => {
    const r = await checkReviewGate(dir, cfg({ enabled: true, blocking: true, block_on: ['critical'] }), coord())
    expect(r.blocked).toBe(false)
  })

  test('block_on high catches a high-severity review even at verdict READY_WITH_FIXES', async () => {
    await writeReview(dir, 'backlog', '---\nverdict: READY_WITH_FIXES\ncritical: 0\nhigh: 2\n---\n')
    const r = await checkReviewGate(dir, cfg({ enabled: true, blocking: true, block_on: ['critical', 'high'] }), coord())
    expect(r.blocked).toBe(true)
    expect(r.messages.join(' ')).toContain('backlog')
  })
})
