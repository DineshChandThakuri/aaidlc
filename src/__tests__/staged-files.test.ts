import os from 'os'
import path from 'path'
import fs from 'fs-extra'
import { execSync } from 'child_process'
import { BaseGate } from '../gates/base.gate.js'
import type { ContextEnvelope } from '../types/agent.types.js'
import type { AaidConfig } from '../types/config.types.js'
import type { GateResult } from '../types/gate.types.js'

// Minimal concrete gate that exposes the protected helper for testing.
class TestGate extends BaseGate {
  readonly name = 'test'
  readonly description = 'test'
  async check(): Promise<GateResult> { return this.pass([]) }
  async staged(extensions?: string[], appPath?: string): Promise<string[]> {
    return this.getStagedFiles(extensions, appPath)
  }
  // silence unused-param strictness on the abstract signature
  _sig(_c: ContextEnvelope, _cfg: AaidConfig): void { void _c; void _cfg }
}

function tmpDir(): string {
  return path.join(os.tmpdir(), `aaid-staged-${Date.now()}-${Math.random().toString(36).slice(2)}`)
}
function git(args: string, cwd: string): void {
  execSync(`git ${args}`, { cwd, stdio: ['pipe', 'pipe', 'pipe'] })
}

describe('BaseGate.getStagedFiles (repo-root resolution)', () => {
  let repo: string
  const origCwd = process.cwd()

  beforeEach(async () => {
    repo = tmpDir()
    await fs.ensureDir(repo)
    git('init', repo)
    git('config user.email test@example.com', repo)
    git('config user.name test', repo)
  })
  afterEach(async () => {
    process.chdir(origCwd)
    await fs.remove(repo)
  })

  test('finds a staged file even when committing from a SUBDIRECTORY (the bug)', async () => {
    // stage a file in a nested app folder
    const appDir = path.join(repo, 'plan-module-api')
    await fs.ensureDir(appDir)
    await fs.writeFile(path.join(appDir, 'api.php'), 'AWS_SECRET="askdhakjsdhadkgahgdgadgadhj";\n', 'utf8')
    git('add plan-module-api/api.php', repo)

    // run from the SUBDIRECTORY — this is what previously returned []
    process.chdir(appDir)
    const files = await new TestGate().staged()
    expect(files.length).toBe(1)
    expect(files[0].replace(/\\/g, '/')).toContain('plan-module-api/api.php')
  })

  test('extension filter still works', async () => {
    await fs.writeFile(path.join(repo, 'a.php'), '<?php\n', 'utf8')
    await fs.writeFile(path.join(repo, 'b.md'), 'notes\n', 'utf8')
    git('add a.php b.md', repo)
    process.chdir(repo)
    const files = await new TestGate().staged(['.php'])
    expect(files.length).toBe(1)
    expect(files[0].endsWith('a.php')).toBe(true)
  })

  test('returns empty when nothing is staged', async () => {
    process.chdir(repo)
    expect(await new TestGate().staged()).toEqual([])
  })

  test('--app polyrepo: repo IS the app dir — staged file at root is NOT filtered out', async () => {
    // service with its own .git whose folder name matches the app path
    const svc = path.join(repo, 'plan-module-api')
    await fs.ensureDir(svc)
    git('init', svc)
    git('config user.email test@example.com', svc)
    git('config user.name test', svc)
    await fs.writeFile(path.join(svc, 'jpt.php'), '<?php\nAWS_SECRET="askdhakjsdhadkgahgdgadgadhj";\n', 'utf8')
    git('add jpt.php', svc)

    process.chdir(svc)
    const files = await new TestGate().staged(undefined, './plan-module-api')
    expect(files.length).toBe(1)
    expect(files[0].endsWith('jpt.php')).toBe(true)
  })

  test('--app monorepo: scopes to the app subfolder, ignores other apps', async () => {
    await fs.ensureDir(path.join(repo, 'api'))
    await fs.ensureDir(path.join(repo, 'web'))
    await fs.writeFile(path.join(repo, 'api', 'a.php'), '<?php\n', 'utf8')
    await fs.writeFile(path.join(repo, 'web', 'b.php'), '<?php\n', 'utf8')
    git('add api/a.php web/b.php', repo)
    process.chdir(repo)
    const files = await new TestGate().staged(undefined, './api')
    expect(files.length).toBe(1)
    expect(files[0].replace(/\\/g, '/')).toContain('api/a.php')
  })
})
