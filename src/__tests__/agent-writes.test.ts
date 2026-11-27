import fs from 'fs-extra'
import os from 'node:os'
import path from 'node:path'
import { detectAttribution } from '../core/attribution.js'
import {
  recordAgentWrite,
  readAgentWrites,
  toRepoRelative,
  ledgerPath,
  type AgentWrite,
} from '../core/agent-writes.js'
import { ledgerRoot } from '../core/agent-writes.js'
import { installAgentHook, settingsPath, HOOK_COMMAND } from '../core/agent-hook.js'
import type { AaidState } from '../core/state-coordinator.js'
import type { PhaseResult } from '../types/agent.types.js'

const HEAD = '2026-08-01T10:00:00.000Z'
const AFTER = '2026-08-01T11:00:00.000Z'
const BEFORE = '2026-07-01T10:00:00.000Z'
const VERSION = '1.16.0'

function write(over: Partial<AgentWrite> = {}): AgentWrite {
  return { path: 'src/a.ts', tool: 'Edit', at: AFTER, source: 'claude-code', ...over }
}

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

// ---------------------------------------------------------------------------
// Level detection from the ledger
// ---------------------------------------------------------------------------

describe('detectAttribution — chat-mode ledger', () => {
  test('agent-assisted when a ledger write since HEAD is staged', () => {
    const attr = detectAttribution({
      state: state(),
      stagedPaths: ['src/a.ts'],
      headCommitDate: HEAD,
      version: VERSION,
      agentWrites: [write()],
    })
    expect(attr.level).toBe('agent-assisted')
    expect(attr.chatSources).toEqual(['claude-code'])
    expect(attr.chatFiles).toEqual(['src/a.ts'])
  })

  test('AAID-Agents stays empty — a harness is not an aaid agent', () => {
    const attr = detectAttribution({
      state: state(), stagedPaths: ['src/a.ts'], headCommitDate: HEAD, version: VERSION,
      agentWrites: [write()],
    })
    expect(attr.agents).toEqual([])
  })

  test('works with no state at all', () => {
    const attr = detectAttribution({
      state: null, stagedPaths: ['src/a.ts'], headCommitDate: HEAD, version: VERSION,
      agentWrites: [write()],
    })
    expect(attr.level).toBe('agent-assisted')
  })

  test('human when the ledger names a file that is not staged', () => {
    const attr = detectAttribution({
      state: state(), stagedPaths: ['src/b.ts'], headCommitDate: HEAD, version: VERSION,
      agentWrites: [write({ path: 'src/a.ts' })],
    })
    expect(attr.level).toBe('human')
    expect(attr.chatSources).toBeUndefined()
  })

  // The case that made the HEAD-date cutoff the right design: the agent's edit
  // was committed, so a later hand-edit of the same file must not inherit it.
  test('human when the ledger entry predates HEAD (agent work already committed)', () => {
    const attr = detectAttribution({
      state: state(), stagedPaths: ['src/a.ts'], headCommitDate: HEAD, version: VERSION,
      agentWrites: [write({ at: BEFORE })],
    })
    expect(attr.level).toBe('human')
  })

  test('an entry exactly at HEAD is already committed, so it does not count', () => {
    const attr = detectAttribution({
      state: state(), stagedPaths: ['src/a.ts'], headCommitDate: HEAD, version: VERSION,
      agentWrites: [write({ at: HEAD })],
    })
    expect(attr.level).toBe('human')
  })

  test('an unparseable timestamp does not count', () => {
    const attr = detectAttribution({
      state: state(), stagedPaths: ['src/a.ts'], headCommitDate: HEAD, version: VERSION,
      agentWrites: [write({ at: 'not-a-date' })],
    })
    expect(attr.level).toBe('human')
  })

  test('path matching is case-insensitive and separator-agnostic', () => {
    const attr = detectAttribution({
      state: state(), stagedPaths: ['src/A.ts'], headCommitDate: HEAD, version: VERSION,
      agentWrites: [write({ path: 'src/a.ts' })],
    })
    expect(attr.level).toBe('agent-assisted')
  })
})

// ---------------------------------------------------------------------------
// Precedence against the other evidence sources
// ---------------------------------------------------------------------------

describe('detectAttribution — precedence', () => {
  test('an aaid agent run outranks a chat write on the same file', () => {
    const attr = detectAttribution({
      state: state({ history: [entry({ filesTouched: ['src/a.ts'] })] }),
      stagedPaths: ['src/a.ts'], headCommitDate: HEAD, version: VERSION,
      agentWrites: [write()],
    })
    expect(attr.level).toBe('agent-authored')
    expect(attr.agents).toEqual(['dev'])
  })

  test('a chat write outranks gates alone', () => {
    const attr = detectAttribution({
      state: state({
        gates: {
          lastRun: { 'code-standards': AFTER },
          results: { 'code-standards': { gate: 'code-standards', passed: true, timestamp: AFTER } as never },
        },
      }),
      stagedPaths: ['src/a.ts'], headCommitDate: HEAD, version: VERSION,
      agentWrites: [write()],
    })
    expect(attr.level).toBe('agent-assisted')
    // Gates are still recorded — the commit did pass them.
    expect(attr.gates['code-standards']).toBe('pass')
  })

  test('an explicit --level human overrides the ledger but keeps the evidence visible', () => {
    const attr = detectAttribution({
      state: state(), stagedPaths: ['src/a.ts'], headCommitDate: HEAD, version: VERSION,
      agentWrites: [write()], declaredLevel: 'human',
    })
    expect(attr.level).toBe('human')
    expect(attr.agents).toEqual([])
    expect(attr.chatFiles).toEqual(['src/a.ts'])
  })

  test('multiple writes collapse to unique sorted paths and sources', () => {
    const attr = detectAttribution({
      state: state(), stagedPaths: ['src/b.ts', 'src/a.ts'], headCommitDate: HEAD, version: VERSION,
      agentWrites: [
        write({ path: 'src/b.ts' }),
        write({ path: 'src/a.ts' }),
        write({ path: 'src/a.ts', tool: 'Write' }),
      ],
    })
    expect(attr.chatFiles).toEqual(['src/a.ts', 'src/b.ts'])
    expect(attr.chatSources).toEqual(['claude-code'])
  })
})

// ---------------------------------------------------------------------------
// Ledger IO
// ---------------------------------------------------------------------------

describe('agent-write ledger', () => {
  let dir: string

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aaid-ledger-'))
  })

  afterEach(async () => {
    await fs.remove(dir)
  })

  test('a missing ledger reads as empty, not an error', async () => {
    await expect(readAgentWrites(dir)).resolves.toEqual([])
  })

  test('appends and reads back in order', async () => {
    await recordAgentWrite(dir, write({ path: 'src/a.ts' }))
    await recordAgentWrite(dir, write({ path: 'src/b.ts' }))
    const all = await readAgentWrites(dir)
    expect(all.map(w => w.path)).toEqual(['src/a.ts', 'src/b.ts'])
  })

  test('skips torn and unparseable lines but keeps the rest', async () => {
    await recordAgentWrite(dir, write({ path: 'src/a.ts' }))
    await fs.appendFile(ledgerPath(dir), '{"path":"src/broken.ts"\n')  // truncated
    await fs.appendFile(ledgerPath(dir), 'not json at all\n')
    await fs.appendFile(ledgerPath(dir), '{"tool":"Edit"}\n')          // no path/at
    await recordAgentWrite(dir, write({ path: 'src/c.ts' }))

    const all = await readAgentWrites(dir)
    expect(all.map(w => w.path)).toEqual(['src/a.ts', 'src/c.ts'])
  })

  test('defaults tool and source when a line omits them', async () => {
    await fs.outputFile(ledgerPath(dir), `${JSON.stringify({ path: 'src/a.ts', at: AFTER })}\n`)
    const [entry] = await readAgentWrites(dir)
    expect(entry.tool).toBe('unknown')
    expect(entry.source).toBe('claude-code')
  })

  test('toRepoRelative produces POSIX repo-relative paths from absolute input', () => {
    expect(toRepoRelative(dir, path.join(dir, 'src', 'a.ts'))).toBe('src/a.ts')
  })

  test('toRepoRelative leaves a path outside the repo alone rather than emitting ..', () => {
    const outside = path.resolve(dir, '..', 'elsewhere', 'x.ts')
    expect(toRepoRelative(dir, outside)).not.toMatch(/^\.\./)
  })
})

// ---------------------------------------------------------------------------
// Ledger location. The writer (a Claude Code hook, cwd = workspace root) and the
// reader (inside `git commit`, cwd = the repo being committed to) are different
// directories in a polyrepo workspace. Every test before 2.1.1 assumed one repo,
// which is exactly why the mismatch shipped.
// ---------------------------------------------------------------------------

describe('ledgerRoot', () => {
  test('prefers the config directory — the one anchor both sides can see', () => {
    expect(ledgerRoot('/ws/backend', '/ws')).toBe('/ws')
  })

  test('falls back to the starting directory when there is no config', () => {
    expect(ledgerRoot('/ws/backend', null)).toBe('/ws/backend')
  })

  test('single-repo projects are unaffected — the two coincide', () => {
    expect(ledgerRoot('/repo', '/repo')).toBe('/repo')
  })

  test('a workspace-root write is readable from a service repo', async () => {
    const ws = await fs.mkdtemp(path.join(os.tmpdir(), 'aaid-ws-'))
    const service = path.join(ws, 'backend')
    await fs.ensureDir(service)
    try {
      // Writer: hook fires at the workspace root, records a workspace-relative path.
      await recordAgentWrite(ledgerRoot(ws, ws), write({ path: 'backend/src.ts' }))

      // Reader: commit runs inside the service, but resolves the same ledger.
      const found = await readAgentWrites(ledgerRoot(service, ws))
      expect(found.map(w => w.path)).toEqual(['backend/src.ts'])

      // Resolving by git root instead — the pre-2.1.1 behaviour — finds nothing.
      expect(await readAgentWrites(service)).toEqual([])
    } finally {
      await fs.remove(ws)
    }
  })

  test('a workspace-relative ledger path still matches a service-relative staged path', () => {
    // The service repo stages `src.ts`; the ledger holds `backend/src.ts`.
    const attr = detectAttribution({
      state: state(),
      stagedPaths: ['src.ts'],
      headCommitDate: HEAD,
      version: VERSION,
      agentWrites: [write({ path: 'backend/src.ts' })],
    })
    expect(attr.level).toBe('agent-assisted')
  })
})

// ---------------------------------------------------------------------------
// Hook installation — must never damage a developer's own settings
// ---------------------------------------------------------------------------

describe('installAgentHook', () => {
  let dir: string

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aaid-hook-'))
  })

  afterEach(async () => {
    await fs.remove(dir)
  })

  test('creates settings.json with the PostToolUse hook', async () => {
    await expect(installAgentHook(dir)).resolves.toBe('installed')
    const parsed = JSON.parse(await fs.readFile(settingsPath(dir), 'utf8'))
    expect(parsed.hooks.PostToolUse[0].hooks[0].command).toBe(HOOK_COMMAND)
  })

  test('is idempotent', async () => {
    await installAgentHook(dir)
    await expect(installAgentHook(dir)).resolves.toBe('already-present')
    const parsed = JSON.parse(await fs.readFile(settingsPath(dir), 'utf8'))
    expect(parsed.hooks.PostToolUse).toHaveLength(1)
  })

  test('preserves unrelated settings and hooks the developer already had', async () => {
    await fs.outputJson(settingsPath(dir), {
      permissions: { allow: ['Bash(npm test)'] },
      hooks: {
        PostToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'my-own-thing' }] }],
        PreToolUse: [{ matcher: 'Write', hooks: [{ type: 'command', command: 'lint-check' }] }],
      },
    })

    await expect(installAgentHook(dir)).resolves.toBe('installed')

    const parsed = JSON.parse(await fs.readFile(settingsPath(dir), 'utf8'))
    expect(parsed.permissions.allow).toEqual(['Bash(npm test)'])
    expect(parsed.hooks.PreToolUse).toHaveLength(1)
    expect(parsed.hooks.PostToolUse).toHaveLength(2)
    expect(parsed.hooks.PostToolUse[0].hooks[0].command).toBe('my-own-thing')
    expect(parsed.hooks.PostToolUse[1].hooks[0].command).toBe(HOOK_COMMAND)
  })

  test('treats an empty file as a fresh start', async () => {
    await fs.outputFile(settingsPath(dir), '   \n')
    await expect(installAgentHook(dir)).resolves.toBe('installed')
  })

  // Refusing to touch a file we cannot parse is the whole point: silently
  // replacing a developer's permissions block would be far worse than no hook.
  test('leaves an unparseable file completely alone', async () => {
    const broken = '{ "permissions": { oops }'
    await fs.outputFile(settingsPath(dir), broken)
    await expect(installAgentHook(dir)).resolves.toBe('unparseable')
    expect(await fs.readFile(settingsPath(dir), 'utf8')).toBe(broken)
  })

  test('refuses a settings file that is not an object', async () => {
    await fs.outputFile(settingsPath(dir), '["nope"]')
    await expect(installAgentHook(dir)).resolves.toBe('unparseable')
  })
})
