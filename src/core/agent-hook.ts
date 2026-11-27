import fs from 'fs-extra'
import path from 'node:path'

/**
 * The Claude Code `PostToolUse` hook that feeds the agent-write ledger.
 *
 * Unlike the git hooks, this one lives in `.claude/settings.json` — an ordinary
 * repo file. So it is committed and travels with the clone: a teammate who
 * clones the project has chat attribution working without installing anything,
 * which is exactly what `.git/hooks/prepare-commit-msg` can never do.
 *
 * See docs/adr/ADR-001-ai-assistance-attribution.md.
 */

/** Tools that write files. Read/Grep/Glob are deliberately absent: asking an
 *  agent a question about the code is not authorship of it. */
export const HOOK_MATCHER = 'Edit|Write|MultiEdit|NotebookEdit'
export const HOOK_COMMAND = 'aaid note-write'
const HOOK_EVENT = 'PostToolUse'

export type AgentHookOutcome =
  | 'installed'
  | 'already-present'
  | 'unparseable'
  | 'failed'

interface HookCommand {
  type?: string
  command?: string
}

interface HookMatcherEntry {
  matcher?: string
  hooks?: HookCommand[]
}

interface ClaudeSettings {
  hooks?: Record<string, HookMatcherEntry[]>
  [key: string]: unknown
}

export function settingsPath(projectRoot: string): string {
  return path.join(projectRoot, '.claude', 'settings.json')
}

/** True when some matcher entry already runs our command. */
function alreadyPresent(entries: HookMatcherEntry[]): boolean {
  return entries.some(entry =>
    (entry.hooks ?? []).some(h => typeof h.command === 'string' && h.command.includes(HOOK_COMMAND))
  )
}

/**
 * Installs the hook, preserving everything else in the file.
 *
 * `.claude/settings.json` belongs to the developer as much as to aaid — it can
 * hold permissions, env vars and their own hooks. A rewrite that dropped any of
 * that would be a far worse bug than a missing hook, so an existing file that
 * cannot be parsed is reported and left completely alone rather than replaced.
 */
export async function installAgentHook(projectRoot: string): Promise<AgentHookOutcome> {
  const target = settingsPath(projectRoot)

  let settings: ClaudeSettings = {}
  if (await fs.pathExists(target)) {
    try {
      const raw = await fs.readFile(target, 'utf8')
      // An empty file is a valid starting point; `JSON.parse('')` is not.
      settings = raw.trim() === '' ? {} : (JSON.parse(raw) as ClaudeSettings)
      if (settings === null || typeof settings !== 'object' || Array.isArray(settings)) {
        return 'unparseable'
      }
    } catch {
      return 'unparseable'
    }
  }

  const hooks = (settings.hooks && typeof settings.hooks === 'object' && !Array.isArray(settings.hooks))
    ? settings.hooks
    : {}

  const existing = Array.isArray(hooks[HOOK_EVENT]) ? hooks[HOOK_EVENT] : []
  if (alreadyPresent(existing)) return 'already-present'

  const updated: ClaudeSettings = {
    ...settings,
    hooks: {
      ...hooks,
      [HOOK_EVENT]: [
        ...existing,
        {
          matcher: HOOK_MATCHER,
          hooks: [{ type: 'command', command: HOOK_COMMAND }],
        },
      ],
    },
  }

  try {
    await fs.ensureDir(path.dirname(target))
    await fs.writeFile(target, `${JSON.stringify(updated, null, 2)}\n`, 'utf8')
    return 'installed'
  } catch {
    return 'failed'
  }
}
