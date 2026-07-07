import os from 'os'
import path from 'path'
import fs from 'fs-extra'
import { appendMemory, ensureMemoryFile, readMemory } from '../core/memory-writer.js'

function tmpDir(): string {
  return path.join(os.tmpdir(), `aaid-mem-${Date.now()}-${Math.random().toString(36).slice(2)}`)
}

describe('memory-writer', () => {
  let dir: string
  beforeEach(async () => { dir = tmpDir(); await fs.ensureDir(dir) })
  afterEach(async () => { await fs.remove(dir) })

  test('ensureMemoryFile seeds the file with all sections', async () => {
    await ensureMemoryFile(dir)
    const md = await readMemory(dir)
    expect(md).toContain('# Project Memory')
    expect(md).toContain('## Decisions')
    expect(md).toContain('## Gotchas & Bugs')
    expect(md).toContain('## Patterns & Conventions')
    expect(md).toContain('## Domain')
    expect(md).toContain('## Notes')
  })

  test('ensureMemoryFile does not overwrite existing content', async () => {
    await ensureMemoryFile(dir)
    await appendMemory(dir, 'decision', 'keep state.json as source of truth')
    await ensureMemoryFile(dir) // second call must be a no-op
    const md = (await readMemory(dir))!
    expect(md).toContain('keep state.json as source of truth')
  })

  test('appendMemory writes a dated entry under the right section', async () => {
    await appendMemory(dir, 'gotcha', 'charts leak without destroy')
    const md = (await readMemory(dir))!
    const gotchaIdx = md.indexOf('## Gotchas & Bugs')
    const entryIdx  = md.indexOf('charts leak without destroy')
    const patternsIdx = md.indexOf('## Patterns & Conventions')
    expect(entryIdx).toBeGreaterThan(gotchaIdx)
    expect(entryIdx).toBeLessThan(patternsIdx)
    expect(md).toMatch(/- \[\d{4}-\d{2}-\d{2}\] charts leak without destroy/)
  })

  test('type "note" lands in the Notes section', async () => {
    await appendMemory(dir, 'note', 'scores are 0-10, null means no data')
    const md = (await readMemory(dir))!
    const notesIdx = md.indexOf('## Notes')
    expect(md.indexOf('scores are 0-10, null means no data')).toBeGreaterThan(notesIdx)
  })

  test('readMemory returns null when the file does not exist', async () => {
    expect(await readMemory(dir)).toBeNull()
  })
})
