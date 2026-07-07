import os from 'os'
import path from 'path'
import fs from 'fs-extra'
import { writeStoryArtifact } from '../core/status-writer.js'
import type { Story } from '../types/artifact.types.js'

function tmpDir(): string {
  return path.join(os.tmpdir(), `aaid-sw-${Date.now()}-${Math.random().toString(36).slice(2)}`)
}

const story = (over: Partial<Story> = {}): Story => ({
  id: 'STORY-001',
  epicId: '',
  title: 'User login',
  asA: 'user',
  iWant: 'to log in',
  soThat: 'I can access my account',
  acceptanceCriteria: ['valid credentials succeed', 'invalid credentials fail'],
  status: 'backlog',
  storyPoints: 3,
  createdAt: '2026-06-30T10:00:00.000Z',
  updatedAt: '2026-06-30T10:00:00.000Z',
  ...over,
}) as Story

describe('status-writer / writeStoryArtifact (v0.7 layout)', () => {
  let dir: string
  beforeEach(async () => { dir = tmpDir(); await fs.ensureDir(dir) })
  afterEach(async () => { await fs.remove(dir) })

  test('writes the live story record to implementation/<STORY-ID>/story.md', async () => {
    await writeStoryArtifact(dir, story(), undefined)
    const p = path.join(dir, 'aaid_artifacts', 'implementation', 'STORY-001', 'story.md')
    expect(await fs.pathExists(p)).toBe(true)
    const md = await fs.readFile(p, 'utf8')
    expect(md).toContain('# STORY-001: User login')
    expect(md).toContain('AC-1')
  })

  test('acceptance criteria are checked when the story is done', async () => {
    await writeStoryArtifact(dir, story({ status: 'done', completedAt: '2026-07-01T09:00:00.000Z' }), undefined)
    const md = await fs.readFile(
      path.join(dir, 'aaid_artifacts', 'implementation', 'STORY-001', 'story.md'), 'utf8',
    )
    expect(md).toContain('- [x] AC-1')
    expect(md).toContain('**done**')
  })

  test('a blocked story surfaces its blocker', async () => {
    await writeStoryArtifact(dir, story({ status: 'blocked', blockedReason: 'waiting on Redis' }), undefined)
    const md = await fs.readFile(
      path.join(dir, 'aaid_artifacts', 'implementation', 'STORY-001', 'story.md'), 'utf8',
    )
    expect(md).toContain('## Blocker')
    expect(md).toContain('waiting on Redis')
  })
})
