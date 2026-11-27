import os from 'os'
import path from 'path'
import fs from 'fs-extra'
import { execFileSync } from 'node:child_process'
import { resolveRepoSources, describeSources, SourceError } from '../core/reports/sources.js'
import type { AaidConfig } from '../types/config.types.js'

/**
 * Real repositories rather than mocks: the whole question is what `git rev-parse`
 * reports on this platform, and a mock would assert our assumptions instead. The
 * first version of this resolver passed every reasoning check and still matched
 * nothing on Windows, because `repoRoot` normalises to backslashes while the
 * comparison used forward slashes.
 */

function git(args: string[], cwd: string): void {
  execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
}

function initRepo(dir: string): void {
  fs.ensureDirSync(dir)
  git(['init', '-q', '.'], dir)
  git(['config', 'user.email', 'd@e.io'], dir)
  git(['config', 'user.name', 'Dev'], dir)
  fs.writeFileSync(path.join(dir, 'f.txt'), 'x')
  git(['add', '-A'], dir)
  git(['commit', '-qm', 'init'], dir)
}

function config(over: Partial<AaidConfig> = {}): AaidConfig {
  return {
    project: { name: 'ws', stack: 'typescript', patterns: [] },
    agents: { enabled: ['dev'] },
    ...over,
  } as unknown as AaidConfig
}

function workspaceConfig(): AaidConfig {
  return config({
    workspace: true,
    apps: [
      { name: 'backend', path: './backend', language: 'typescript' },
      { name: 'frontend', path: './frontend', language: 'typescript' },
    ],
  } as Partial<AaidConfig>)
}

describe('resolveRepoSources — polyrepo workspace', () => {
  let ws: string

  beforeEach(() => {
    ws = fs.mkdtempSync(path.join(os.tmpdir(), 'aaid-src-'))
    initRepo(path.join(ws, 'backend'))
    initRepo(path.join(ws, 'frontend'))
  })

  afterEach(() => { fs.removeSync(ws) })

  test('a workspace root with no repo of its own resolves to every service', () => {
    const sources = resolveRepoSources(workspaceConfig(), { cwd: ws, configDir: ws })
    expect(sources.map(s => s.name)).toEqual(['backend', 'frontend'])
  })

  test('--app narrows to one service', () => {
    const sources = resolveRepoSources(workspaceConfig(), { cwd: ws, configDir: ws, app: 'frontend' })
    expect(sources).toHaveLength(1)
    expect(sources[0].name).toBe('frontend')
  })

  test('running inside a service scopes to it, and keeps its name', () => {
    const sources = resolveRepoSources(workspaceConfig(), {
      cwd: path.join(ws, 'backend'), configDir: ws,
    })
    expect(sources).toHaveLength(1)
    expect(sources[0].name).toBe('backend')
  })

  test('an unknown --app lists what is available rather than failing blankly', () => {
    expect(() => resolveRepoSources(workspaceConfig(), { cwd: ws, configDir: ws, app: 'nope' }))
      .toThrow(/backend, frontend/)
  })

  test('a configured app that is not a repo is skipped, not counted', () => {
    fs.ensureDirSync(path.join(ws, 'docs'))
    const cfg = config({
      workspace: true,
      apps: [
        { name: 'backend', path: './backend', language: 'typescript' },
        { name: 'docs', path: './docs', language: 'typescript' },
      ],
    } as Partial<AaidConfig>)

    expect(resolveRepoSources(cfg, { cwd: ws, configDir: ws }).map(s => s.name)).toEqual(['backend'])
  })

  test('no repositories at all explains where to look', () => {
    fs.ensureDirSync(path.join(ws, 'a'))
    const cfg = config({
      workspace: true,
      apps: [{ name: 'a', path: './a', language: 'typescript' }],
    } as Partial<AaidConfig>)

    expect(() => resolveRepoSources(cfg, { cwd: ws, configDir: ws })).toThrow(SourceError)
    expect(() => resolveRepoSources(cfg, { cwd: ws, configDir: ws })).toThrow(/apps:/)
  })
})

describe('resolveRepoSources — single repo and monorepo', () => {
  let dir: string

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aaid-single-'))
    initRepo(dir)
  })

  afterEach(() => { fs.removeSync(dir) })

  test('a single repo resolves to itself, unnamed', () => {
    const sources = resolveRepoSources(config(), { cwd: dir, configDir: dir })
    expect(sources).toHaveLength(1)
    expect(sources[0].name).toBeNull()
  })

  test('a subdirectory still resolves to the repository root', () => {
    const sub = path.join(dir, 'src', 'deep')
    fs.ensureDirSync(sub)
    const sources = resolveRepoSources(config(), { cwd: sub, configDir: dir })
    expect(sources).toHaveLength(1)
    expect(path.resolve(sources[0].dir)).toBe(path.resolve(dir))
  })

  // A monorepo app shares the root's history. Treating it as its own source would
  // count the same commits once per service.
  test('a monorepo app is not treated as a separate repository', () => {
    fs.ensureDirSync(path.join(dir, 'apps', 'web'))
    const cfg = config({
      workspace: true,
      apps: [{ name: 'web', path: './apps/web', language: 'typescript' }],
    } as Partial<AaidConfig>)

    // From the root — which IS a repo here — scoping is the repo itself.
    const sources = resolveRepoSources(cfg, { cwd: dir, configDir: dir })
    expect(sources).toHaveLength(1)
    expect(path.resolve(sources[0].dir)).toBe(path.resolve(dir))
  })

  test('--app on a non-workspace project is rejected', () => {
    expect(() => resolveRepoSources(config(), { cwd: dir, configDir: dir, app: 'x' }))
      .toThrow(/requires workspace mode/)
  })
})

describe('describeSources', () => {
  test('names the service when there is exactly one', () => {
    expect(describeSources([{ name: 'backend', dir: '/x' }])).toBe('backend')
  })

  test('falls back to a neutral phrase for an unnamed single repo', () => {
    expect(describeSources([{ name: null, dir: '/x' }])).toBe('this repository')
  })

  test('lists every service when several were read', () => {
    expect(describeSources([
      { name: 'backend', dir: '/a' },
      { name: 'frontend', dir: '/b' },
    ])).toBe('2 services — backend, frontend')
  })
})
