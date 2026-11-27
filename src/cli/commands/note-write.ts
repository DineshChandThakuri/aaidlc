import { Command } from 'commander'
import * as git from '../../core/git.js'
import { recordAgentWrite, toRepoRelative, ledgerRoot, type AgentWrite } from '../../core/agent-writes.js'
import { loadConfig, getConfigDir } from '../../core/config-loader.js'

// ---------------------------------------------------------------------------
// `aaid note-write` — records one agent file write to the ledger.
//
// Invoked by a Claude Code PostToolUse hook, which is inside the user's editing
// session. Two rules follow from that and override everything else:
//
//   1. It must ALWAYS exit 0. A recording failure that breaks the session — or
//      worse, makes the agent's edit look failed — is far more damaging than an
//      unlabelled commit.
//   2. It must be silent on the happy path. This runs after every single Edit;
//      output would bury the agent's own.
//
// See docs/adr/ADR-001-ai-assistance-attribution.md.
// ---------------------------------------------------------------------------

/** Tools whose payloads carry a file path we care about. */
const WRITE_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit'])

interface HookPayload {
  tool_name?: string
  tool_input?: {
    file_path?: string
    notebook_path?: string
  }
}

/** Reads the whole of stdin. Resolves to '' when nothing is piped in. */
async function readStdin(): Promise<string> {
  // A hook always pipes; a human running the command by hand does not, and must
  // not be left hanging on a TTY that will never produce input.
  if (process.stdin.isTTY === true) return ''

  return new Promise<string>((resolve) => {
    let data = ''
    let settled = false
    const done = (): void => {
      if (settled) return
      settled = true
      resolve(data)
    }

    // A stdin that never ends would hang the agent's tool call, so cap the wait.
    const timer = setTimeout(done, 2_000)
    timer.unref?.()

    process.stdin.setEncoding('utf8')
    process.stdin.on('data', (chunk: string) => { data += chunk })
    process.stdin.on('end', () => { clearTimeout(timer); done() })
    process.stdin.on('error', () => { clearTimeout(timer); done() })
  })
}

/** Pulls the written path out of a PostToolUse payload, if it is a write tool. */
function pathFromPayload(raw: string): { filePath: string; tool: string } | null {
  let payload: HookPayload
  try {
    payload = JSON.parse(raw) as HookPayload
  } catch {
    return null
  }

  const tool = payload.tool_name
  if (typeof tool !== 'string' || !WRITE_TOOLS.has(tool)) return null

  const filePath = payload.tool_input?.file_path ?? payload.tool_input?.notebook_path
  if (typeof filePath !== 'string' || filePath.trim() === '') return null

  return { filePath, tool }
}

export function registerNoteWriteCommand(program: Command): void {
  program
    .command('note-write')
    .description('Record an agent file write for commit attribution (used by the Claude Code hook)')
    .option('--path <path>', 'Record this path directly instead of reading a hook payload from stdin')
    .option('--tool <tool>', 'Tool name to record with --path', 'Edit')
    .option('--source <source>', 'Agent harness that produced the write', 'claude-code')
    .option('--print', 'Print what was recorded — for verifying the hook is wired up')
    .action(async (opts: { path?: string; tool?: string; source?: string; print?: boolean }) => {
      try {
        // Load config purely to populate getConfigDir(): in a polyrepo workspace
        // the ledger must land beside aaid.config.yaml, not in whichever service
        // repo happens to be underfoot, or the commit hook will never find it.
        // A project with no config still works — it falls back to the git root.
        await loadConfig().catch(() => null)
        const gitRoot = git.repoRoot(process.cwd()) ?? process.cwd()
        const cwd = ledgerRoot(gitRoot, getConfigDir())

        let filePath: string
        let tool: string

        if (opts.path) {
          filePath = opts.path
          tool = opts.tool ?? 'Edit'
        } else {
          const parsed = pathFromPayload(await readStdin())
          // Not a write tool, or not a payload at all. Nothing to record, and
          // nothing wrong: PostToolUse may be configured more broadly than the
          // tools we track.
          if (!parsed) return
          filePath = parsed.filePath
          tool = parsed.tool
        }

        const entry: AgentWrite = {
          path: toRepoRelative(cwd, filePath),
          tool,
          at: new Date().toISOString(),
          source: opts.source ?? 'claude-code',
        }

        const recorded = await recordAgentWrite(cwd, entry)

        if (opts.print) {
          process.stdout.write(
            recorded
              ? `recorded ${entry.path} (${entry.tool})\n`
              : `could not write the ledger — ${entry.path} not recorded\n`
          )
        }
      } catch {
        // Swallow everything. See the header: never break the session.
      }
    })
}
