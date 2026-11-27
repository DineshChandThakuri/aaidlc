import { execSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { logger } from './logger.js'
import { getConfigDir } from './config-loader.js'
import { redactAll, looksLikeSecret, isValidEnvVarName } from './secret-utils.js'

/**
 * Where a provider's API key can come from. aaid reads keys; it never writes,
 * echoes or stores them.
 */
export interface ApiKeySource {
  /** Name of the environment variable holding the key. */
  envName?: string
  /** Command whose stdout is the key. Consulted only if the variable is unset. */
  command?: string
}

export function defaultApiKeyEnv(provider: string): string {
  switch (provider) {
    case 'claude': return 'ANTHROPIC_API_KEY'
    case 'openai': return 'OPENAI_API_KEY'
    case 'gemini': return 'GOOGLE_API_KEY'
    default: return ''
  }
}

/**
 * Resolves the API key, in precedence order:
 *
 *   1. the real process environment — always wins, so CI needs no files
 *   2. `.env` beside aaid.config.yaml — read, never created (see below)
 *   3. `agents.api_key_command` — secret manager, nothing on disk
 *
 * Returns undefined when no source yields a key; the caller decides whether that
 * is fatal (an openai-compatible endpoint like Ollama needs no key).
 */
export function resolveApiKey(provider: string, source: ApiKeySource = {}): string | undefined {
  const envName = source.envName?.trim() || defaultApiKeyEnv(provider)

  if (envName) {
    const fromEnv = process.env[envName]
    if (fromEnv?.trim()) return fromEnv.trim()

    const fromFile = readKeyFromEnvFile(envName)
    if (fromFile) return fromFile
  }

  const command = source.command?.trim()
  if (command) return runKeyCommand(command)

  return undefined
}

// ---------------------------------------------------------------------------
// .env (read-only)
// ---------------------------------------------------------------------------

let envFileWarned = false

/**
 * Looks up a single variable in `.env`.
 *
 * aaid never creates this file, and deliberately does not load it into
 * `process.env`: gates spawn child processes (eslint, jest, playwright, semgrep)
 * which inherit the environment, so populating it would hand every secret in the
 * file to every subprocess. Pulling out just the one key we need avoids that.
 */
function readKeyFromEnvFile(name: string): string | undefined {
  const dir = getConfigDir() ?? process.cwd()
  const envPath = join(dir, '.env')
  if (!existsSync(envPath)) return undefined

  let value: string | undefined
  for (const rawLine of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue

    const assignment = line.startsWith('export ') ? line.slice(7).trim() : line
    const eq = assignment.indexOf('=')
    if (eq === -1) continue
    if (assignment.slice(0, eq).trim() !== name) continue

    // First assignment wins, matching dotenv's behaviour.
    value = stripQuotes(assignment.slice(eq + 1).trim())
    break
  }

  if (!value) return undefined

  if (!envFileWarned) {
    envFileWarned = true
    warnIfEnvFileCommittable(dir, envPath)
  }
  return value
}

function stripQuotes(value: string): string {
  if (value.length >= 2) {
    const first = value[0]
    const last = value[value.length - 1]
    if ((first === '"' || first === "'") && first === last) return value.slice(1, -1)
  }
  return value
}

/**
 * Warns when a `.env` holding a live key sits in a git repo that would happily
 * commit it. Only meaningful when this directory is itself a repo root.
 */
function warnIfEnvFileCommittable(dir: string, envPath: string): void {
  if (!existsSync(join(dir, '.git'))) return

  const gitignorePath = join(dir, '.gitignore')
  const patterns = existsSync(gitignorePath)
    ? readFileSync(gitignorePath, 'utf8')
        .split(/\r?\n/)
        .map(l => l.trim().replace(/^\//, ''))
        .filter(l => l && !l.startsWith('#'))
    : []

  const covered = patterns.some(p => p === '.env' || p === '.env*' || p === '.env.*' || p === '*.env')
  if (covered) return

  logger.warn(`${envPath} contains an API key but is not covered by .gitignore.`)
  logger.warn(`Add ".env" to .gitignore before your next commit.`)
}

// ---------------------------------------------------------------------------
// Secret-manager command
// ---------------------------------------------------------------------------

/**
 * Runs `agents.api_key_command` and takes its stdout as the key.
 *
 * The command runs through a shell, which is an injection surface only in the
 * sense that aaid.config.yaml already lives at the same trust level as the code
 * in the repo — anyone who can edit it can run code anyway.
 *
 * stdin is inherited so a vault CLI can prompt for biometric/SSO auth. stdout is
 * captured and never logged. stderr is captured so it can be redacted before
 * surfacing, since we do not control what a third-party CLI prints.
 */
function runKeyCommand(command: string): string {
  try {
    const stdout = execSync(command, {
      encoding: 'utf8',
      timeout: 30_000,
      windowsHide: true,
      stdio: ['inherit', 'pipe', 'pipe'],
    })
    const key = stdout.trim()
    if (!key) {
      throw new Error('command succeeded but produced no output')
    }
    return key
  } catch (err: unknown) {
    const parts: string[] = []
    if (err instanceof Error) parts.push(err.message)
    const stderr = (err as { stderr?: string | Buffer })?.stderr
    if (stderr) parts.push(String(stderr).trim())
    throw new Error(
      `agents.api_key_command failed: ${redactAll(parts.filter(Boolean).join(' — ')) || 'unknown error'}`
    )
  }
}

// ---------------------------------------------------------------------------
// Init-wizard guards
//
// Kept here rather than in the wizard so they are unit-testable — init.ts pulls
// in inquirer/ora, which are ESM-only and cannot be imported by the CJS tests.
// ---------------------------------------------------------------------------

/**
 * Guards the one field where a mistake writes a live credential into a tracked
 * file. Inquirer re-prompts in place on a string return, so a pasted key can
 * never make it into aaid.config.yaml.
 */
export function validateApiKeyEnv(input: string): string | true {
  const value = (input ?? '').trim()

  // Blank is legitimate — a local openai-compatible endpoint needs no key.
  if (!value) return true

  if (looksLikeSecret(value)) {
    return (
      'That is the API key itself, not a variable name.\n' +
      '    This field takes the NAME of the environment variable that holds the key,\n' +
      '    e.g. OPENAI_API_KEY. aaid never stores your key — it reads it at run time.\n' +
      '    You will be shown where to put the key once init finishes.'
    )
  }

  if (!isValidEnvVarName(value)) {
    return 'Use letters, digits and underscores only — e.g. OPENAI_API_KEY.'
  }

  return true
}

/**
 * A project directory inside a consumer cloud-sync folder replicates anything
 * written there, including a `.env`, into cloud version history that is hard to
 * purge. Worth saying out loud before the user picks somewhere to keep a key.
 */
export function cloudSyncWarning(projectRoot: string): string | null {
  const providers = ['OneDrive', 'Dropbox', 'Google Drive', 'iCloud Drive']
  const match = providers.find(p => projectRoot.toLowerCase().includes(p.toLowerCase()))
  return match
    ? `This project is inside a ${match} folder. Keep API keys out of it — a synced ` +
      `.env is copied to the cloud and kept in file-version history.`
    : null
}

// ---------------------------------------------------------------------------
// Help text
// ---------------------------------------------------------------------------

/** Platform-correct instructions for setting an environment variable persistently. */
export function setEnvVarHint(envName: string): string {
  return process.platform === 'win32'
    ? `[Environment]::SetEnvironmentVariable('${envName}','<your-key>','User')`
    : `export ${envName}='<your-key>'   # add to ~/.zshrc or ~/.bashrc`
}

/** The one canonical "here is where the key goes" message. */
export function apiKeyHelp(provider: string, envName: string): string {
  const name = envName || defaultApiKeyEnv(provider) || 'API_KEY'
  return [
    `Missing API key for provider "${provider}".`,
    ``,
    `aaid looks for it in this order:`,
    `  1. the ${name} environment variable`,
    `  2. ${name}=<key> in .env beside aaid.config.yaml`,
    `  3. the command in agents.api_key_command`,
    ``,
    `Set the environment variable (persists for new terminals):`,
    `  ${setEnvVarHint(name)}`,
    ``,
    `Or keep the key out of the filesystem entirely, in aaid.config.yaml:`,
    `  agents:`,
    `    api_key_command: "op read op://Vault/${provider}/credential"`,
    ``,
    `Note: api_key_env takes the variable NAME, never the key itself.`,
  ].join('\n')
}
