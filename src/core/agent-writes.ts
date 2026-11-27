import fs from 'fs-extra'
import path from 'node:path'

/**
 * The agent-write ledger — chat-mode evidence for commit attribution.
 *
 * `state.sdlc.history` records `aaid run <agent>` invocations, which is how
 * `agent-authored` is detected. It records nothing for chat mode: Claude Code
 * editing files leaves no aaid agent run behind, so `agent-assisted` could only
 * ever be *declared* with `--level`, never observed. Every commit made through
 * plain `git commit` therefore under-reported, because the prepare-commit-msg
 * hook has no way to pass a declared level.
 *
 * This ledger closes that. A Claude Code `PostToolUse` hook runs
 * `aaid note-write` after every Edit / Write / MultiEdit, appending one line
 * here. Attribution then joins those paths to the staged set exactly as it
 * already joins `filesTouched` from agent runs.
 *
 * Append-only JSONL rather than JSON: writes arrive one at a time from a hook
 * that must never block the session, and appending a line cannot corrupt the
 * lines already written. A torn or hand-mangled line is skipped, not fatal.
 *
 * Local evidence only — gitignored, like `state.json`. The commit trailer is the
 * durable record; this file just informs it.
 *
 * See docs/adr/ADR-001-ai-assistance-attribution.md.
 */

export interface AgentWrite {
  /** Repo-relative POSIX path the agent wrote. */
  path: string
  /** Tool that performed the write — Edit | Write | MultiEdit | NotebookEdit. */
  tool: string
  /** ISO timestamp of the write. */
  at: string
  /** Agent harness that produced it. Only `claude-code` today. */
  source: string
}

/** Path segments of the ledger, relative to the project root. */
export const LEDGER_SEGMENTS = ['.aaid', 'agent-writes.jsonl'] as const

/** Gitignore entry for the ledger. POSIX separator — git wants forward slashes. */
export const LEDGER_GITIGNORE = '.aaid/agent-writes.jsonl'

export function ledgerPath(projectRoot: string): string {
  return path.join(projectRoot, ...LEDGER_SEGMENTS)
}

/**
 * The one directory the writer and the reader must agree on.
 *
 * They run from different places. `aaid note-write` is fired by a Claude Code
 * hook, whose cwd is wherever the session was opened — usually the workspace
 * root. Attribution runs inside `git commit`, whose cwd is the repository being
 * committed to. In a **polyrepo workspace** those are different directories:
 * the workspace root has no `.git`, and each service is its own repo one level
 * down. Resolving the root as "the git repo" therefore wrote the ledger to the
 * workspace root and read it from the service repo, so chat-mode writes were
 * silently invisible and genuinely agent-written commits reported as `human`.
 *
 * The config directory is the one anchor both sides see: `aaid.config.yaml`
 * sits at the workspace root, and cosmiconfig searches upward from anywhere
 * inside it. Falling back to the git root keeps single-repo projects — where
 * the two have always coincided — behaving exactly as before.
 *
 * Callers must have loaded config first for `getConfigDir()` to be populated.
 */
export function ledgerRoot(startDir: string, configDir: string | null): string {
  return configDir ?? startDir
}

/** Normalises an absolute or relative path to a repo-relative POSIX path. */
export function toRepoRelative(projectRoot: string, filePath: string): string {
  const abs = path.isAbsolute(filePath) ? filePath : path.resolve(projectRoot, filePath)
  const rel = path.relative(projectRoot, abs)
  // A path outside the project (the agent edited something elsewhere) is kept as
  // given rather than rendered as a pile of `..` segments; it will simply never
  // match a staged path, which is the correct outcome.
  if (rel.startsWith('..')) return filePath.replace(/\\/g, '/')
  return rel.replace(/\\/g, '/')
}

/**
 * Appends one write to the ledger. Callers are hooks: this must never throw, and
 * a failure to record must never surface as an error in the user's session.
 */
export async function recordAgentWrite(
  projectRoot: string,
  entry: AgentWrite
): Promise<boolean> {
  try {
    const target = ledgerPath(projectRoot)
    await fs.ensureDir(path.dirname(target))
    await fs.appendFile(target, `${JSON.stringify(entry)}\n`, 'utf8')
    return true
  } catch {
    return false
  }
}

/**
 * Reads the ledger, skipping unparseable or incomplete lines. A missing file is
 * the normal case (no agent has written anything yet), not an error.
 */
export async function readAgentWrites(projectRoot: string): Promise<AgentWrite[]> {
  let raw: string
  try {
    raw = await fs.readFile(ledgerPath(projectRoot), 'utf8')
  } catch {
    return []
  }

  const out: AgentWrite[] = []
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (trimmed === '') continue
    try {
      const parsed = JSON.parse(trimmed) as Partial<AgentWrite>
      // Only `path` and `at` are load-bearing; the rest are descriptive.
      if (typeof parsed.path !== 'string' || typeof parsed.at !== 'string') continue
      out.push({
        path: parsed.path,
        at: parsed.at,
        tool: typeof parsed.tool === 'string' ? parsed.tool : 'unknown',
        source: typeof parsed.source === 'string' ? parsed.source : 'claude-code',
      })
    } catch {
      continue // a torn append or a hand-edit; the other lines still count
    }
  }
  return out
}
