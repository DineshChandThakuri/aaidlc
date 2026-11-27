import os from 'os'
import path from 'path'
import fs from 'fs-extra'
import { resolveApiKey, apiKeyHelp, defaultApiKeyEnv } from '../core/api-key.js'
import { loadConfig, clearConfigCache } from '../core/config-loader.js'

const ENV_NAME = 'AAID_TEST_API_KEY'

function tmpDir(): string {
  return path.join(os.tmpdir(), `aaid-key-${Date.now()}-${Math.random().toString(36).slice(2)}`)
}

const MINIMAL_CONFIG = `project:
  name: "keytest"
agents:
  ai_provider: "openai"
  model: "gpt-4o-mini"
  api_key_env: "${ENV_NAME}"
`

/** Points getConfigDir() at a temp project so .env resolution is exercised for real. */
async function useProject(dir: string): Promise<void> {
  await fs.ensureDir(dir)
  await fs.writeFile(path.join(dir, 'aaid.config.yaml'), MINIMAL_CONFIG, 'utf8')
  clearConfigCache()
  await loadConfig(dir)
}

describe('resolveApiKey', () => {
  let dir: string

  beforeEach(async () => {
    dir = tmpDir()
    delete process.env[ENV_NAME]
    await useProject(dir)
  })

  afterEach(async () => {
    delete process.env[ENV_NAME]
    clearConfigCache()
    await fs.remove(dir)
  })

  test('reads the environment variable', () => {
    process.env[ENV_NAME] = 'sk-from-env'
    expect(resolveApiKey('openai', { envName: ENV_NAME })).toBe('sk-from-env')
  })

  test('trims surrounding whitespace from the environment value', () => {
    process.env[ENV_NAME] = '  sk-padded  '
    expect(resolveApiKey('openai', { envName: ENV_NAME })).toBe('sk-padded')
  })

  test('falls back to the provider default variable name', () => {
    process.env.OPENAI_API_KEY = 'sk-default-name'
    try {
      expect(resolveApiKey('openai', {})).toBe('sk-default-name')
    } finally {
      delete process.env.OPENAI_API_KEY
    }
  })

  test('reads .env beside aaid.config.yaml when the variable is unset', async () => {
    await fs.writeFile(path.join(dir, '.env'), `${ENV_NAME}=sk-from-dotenv\n`, 'utf8')
    expect(resolveApiKey('openai', { envName: ENV_NAME })).toBe('sk-from-dotenv')
  })

  test('the real environment beats .env', async () => {
    await fs.writeFile(path.join(dir, '.env'), `${ENV_NAME}=sk-from-dotenv\n`, 'utf8')
    process.env[ENV_NAME] = 'sk-from-env'
    expect(resolveApiKey('openai', { envName: ENV_NAME })).toBe('sk-from-env')
  })

  test('never loads the whole .env into process.env', async () => {
    await fs.writeFile(
      path.join(dir, '.env'),
      `${ENV_NAME}=sk-wanted\nAAID_TEST_UNRELATED_SECRET=stripe-key\n`,
      'utf8'
    )
    resolveApiKey('openai', { envName: ENV_NAME })
    // A subprocess spawned by a gate must not inherit unrelated secrets.
    expect(process.env.AAID_TEST_UNRELATED_SECRET).toBeUndefined()
    expect(process.env[ENV_NAME]).toBeUndefined()
  })

  test('parses .env comments, blank lines, export prefix and quotes', async () => {
    await fs.writeFile(
      path.join(dir, '.env'),
      ['# a comment', '', `export ${ENV_NAME}="sk-quoted"`, 'OTHER=x'].join('\n'),
      'utf8'
    )
    expect(resolveApiKey('openai', { envName: ENV_NAME })).toBe('sk-quoted')
  })

  test('ignores a .env that does not define the variable', async () => {
    await fs.writeFile(path.join(dir, '.env'), 'SOMETHING_ELSE=1\n', 'utf8')
    expect(resolveApiKey('openai', { envName: ENV_NAME })).toBeUndefined()
  })

  test('runs api_key_command when nothing else yields a key', () => {
    expect(resolveApiKey('openai', { envName: ENV_NAME, command: 'echo sk-from-command' }))
      .toBe('sk-from-command')
  })

  test('does not run api_key_command when the variable is set', () => {
    process.env[ENV_NAME] = 'sk-from-env'
    expect(resolveApiKey('openai', { envName: ENV_NAME, command: 'echo sk-from-command' }))
      .toBe('sk-from-env')
  })

  test('surfaces a failing api_key_command as an actionable error', () => {
    expect(() =>
      resolveApiKey('openai', { envName: ENV_NAME, command: 'aaid-no-such-binary-xyz' })
    ).toThrow(/api_key_command failed/)
  })

  test('returns undefined when no source provides a key', () => {
    expect(resolveApiKey('openai', { envName: ENV_NAME })).toBeUndefined()
  })
})

describe('apiKeyHelp', () => {
  test('names all three sources and warns off the api_key_env mistake', () => {
    const help = apiKeyHelp('openai', 'OPENAI_API_KEY')
    expect(help).toContain('OPENAI_API_KEY environment variable')
    expect(help).toContain('.env beside aaid.config.yaml')
    expect(help).toContain('agents.api_key_command')
    expect(help).toContain('api_key_env takes the variable NAME')
  })

  test('gives the platform-correct set command', () => {
    const help = apiKeyHelp('openai', 'OPENAI_API_KEY')
    expect(help).toContain(
      process.platform === 'win32' ? 'SetEnvironmentVariable' : 'export OPENAI_API_KEY'
    )
  })
})

describe('defaultApiKeyEnv', () => {
  test.each([
    ['claude', 'ANTHROPIC_API_KEY'],
    ['openai', 'OPENAI_API_KEY'],
    ['gemini', 'GOOGLE_API_KEY'],
    ['openai-compatible', ''],
  ])('%s → %s', (provider, expected) => {
    expect(defaultApiKeyEnv(provider)).toBe(expected)
  })
})
