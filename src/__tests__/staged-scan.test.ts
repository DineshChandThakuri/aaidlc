import os from 'os'
import path from 'path'
import fs from 'fs-extra'
import { scanStaged, isBlocking } from '../core/staged-scan.js'
import type { StagedFile } from '../core/git.js'

function tmpDir(): string {
  return path.join(os.tmpdir(), `aaid-scan-${Date.now()}-${Math.random().toString(36).slice(2)}`)
}

function staged(filePath: string, status = 'M'): StagedFile {
  return { path: filePath, status, insertions: 1, deletions: 0 }
}

describe('scanStaged', () => {
  let dir: string

  beforeEach(async () => { dir = tmpDir(); await fs.ensureDir(dir) })
  afterEach(async () => { await fs.remove(dir) })

  async function write(rel: string, content: string): Promise<void> {
    await fs.outputFile(path.join(dir, rel), content, 'utf8')
  }

  test('flags a key-shaped token inside a source file', async () => {
    await write('src/config.ts', 'export const KEY = "sk-proj-abcdefghijklmnopqrstuvwxyz0123"\n')
    const findings = await scanStaged([staged('src/config.ts')], dir)

    expect(findings).toHaveLength(1)
    expect(findings[0].kind).toBe('secret-content')
    expect(isBlocking(findings[0])).toBe(true)
  })

  test('masks the credential rather than echoing it in the finding', async () => {
    const key = 'sk-proj-abcdefghijklmnopqrstuvwxyz0123'
    await write('src/config.ts', `const K = "${key}"\n`)
    const findings = await scanStaged([staged('src/config.ts')], dir)

    expect(findings[0].detail).not.toContain(key)
    expect(findings[0].detail).toContain('…')
  })

  test('flags credential-bearing filenames even when the content looks harmless', async () => {
    await write('.env', 'PORT=3000\n')
    const findings = await scanStaged([staged('.env', 'A')], dir)

    expect(findings.some(f => f.kind === 'risky-filename')).toBe(true)
  })

  test.each([['id_rsa'], ['server.pem'], ['cert.p12'], ['app.key'], ['.npmrc']])(
    'flags %s by name',
    async (name) => {
      await write(name, 'x\n')
      const findings = await scanStaged([staged(name, 'A')], dir)
      expect(findings.some(f => f.kind === 'risky-filename')).toBe(true)
    }
  )

  test('reports both the name and the content when a .env holds a real key', async () => {
    await write('.env', 'OPENAI_API_KEY=sk-proj-abcdefghijklmnopqrstuvwxyz0123\n')
    const findings = await scanStaged([staged('.env', 'A')], dir)

    expect(findings.map(f => f.kind).sort()).toEqual(['risky-filename', 'secret-content'])
  })

  test('stays silent on ordinary source', async () => {
    await write('src/app.ts', 'export const port = 3000\n')
    expect(await scanStaged([staged('src/app.ts')], dir)).toEqual([])
  })

  test('does not flag a variable NAME that merely mentions a key', async () => {
    await write('src/app.ts', 'const name = process.env.OPENAI_API_KEY\n')
    expect(await scanStaged([staged('src/app.ts')], dir)).toEqual([])
  })

  test('skips deletions — removing a secret is the opposite of a problem', async () => {
    // Nothing written to disk: the file is gone, as after `git rm`.
    expect(await scanStaged([staged('.env', 'D')], dir)).toEqual([])
  })

  test('flags an oversized file without reading it for keys', async () => {
    await write('dist/bundle.js', 'x'.repeat(3 * 1024 * 1024))
    const findings = await scanStaged([staged('dist/bundle.js', 'A')], dir)

    expect(findings).toHaveLength(1)
    expect(findings[0].kind).toBe('large-file')
    expect(isBlocking(findings[0])).toBe(false)
  })

  test('does not read binary extensions looking for keys', async () => {
    await write('logo.png', 'sk-proj-abcdefghijklmnopqrstuvwxyz0123')
    expect(await scanStaged([staged('logo.png', 'A')], dir)).toEqual([])
  })

  test('a file that vanished after staging is skipped, not an error', async () => {
    await expect(scanStaged([staged('src/ghost.ts')], dir)).resolves.toEqual([])
  })

  test('scans every staged file, not just the first', async () => {
    await write('src/a.ts', 'const a = "sk-ant-abcdefghijklmnopqrstuvwxyz01"\n')
    await write('src/b.ts', 'const b = "AIzaAbcdefghijklmnopqrstuvwxyz012"\n')
    const findings = await scanStaged([staged('src/a.ts'), staged('src/b.ts')], dir)

    expect(findings.map(f => f.file).sort()).toEqual(['src/a.ts', 'src/b.ts'])
  })
})
