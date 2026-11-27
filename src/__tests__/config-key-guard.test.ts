import os from 'os'
import path from 'path'
import fs from 'fs-extra'
import { loadConfig, clearConfigCache, getConfigDir } from '../core/config-loader.js'

function tmpDir(): string {
  return path.join(os.tmpdir(), `aaid-cfg-${Date.now()}-${Math.random().toString(36).slice(2)}`)
}

async function writeConfig(dir: string, agentsBlock: string): Promise<void> {
  await fs.ensureDir(dir)
  await fs.writeFile(
    path.join(dir, 'aaid.config.yaml'),
    `project:\n  name: "guardtest"\nagents:\n${agentsBlock}`,
    'utf8'
  )
  clearConfigCache()
}

describe('api_key_env guard', () => {
  let dir: string

  beforeEach(() => { dir = tmpDir() })
  afterEach(async () => { clearConfigCache(); await fs.remove(dir) })

  test('rejects a pasted OpenAI key and says to rotate it', async () => {
    await writeConfig(
      dir,
      `  ai_provider: "openai"\n  model: "gpt-4o-mini"\n` +
        `  api_key_env: "sk-proj-8jx8W0Dw4wkarVXnxJnXwN4MLBSc3hajbMTzVl3yBpHKGOhtsXUEOqM16kzd7"\n`
    )

    await expect(loadConfig(dir)).rejects.toThrow(/looks like an API key/)
    await expect(loadConfig(dir)).rejects.toThrow(/Revoke and reissue/)
  })

  test('masks the offending key rather than echoing it back', async () => {
    const key = 'sk-proj-8jx8W0Dw4wkarVXnxJnXwN4MLBSc3hajbMTzVl3yBpHKGOhtsXUEOqM16kzd7'
    await writeConfig(
      dir,
      `  ai_provider: "openai"\n  model: "gpt-4o-mini"\n  api_key_env: "${key}"\n`
    )

    await expect(loadConfig(dir)).rejects.toThrow(/sk-proj-…kzd7/)
    await expect(loadConfig(dir)).rejects.not.toThrow(new RegExp(key))
  })

  test.each([
    ['Anthropic', 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789-AA'],
    ['Google',    'AIzaSyD-abcdefghijklmnopqrstuvwxyz01234567'],
    ['Groq',      'gsk_abcdefghijklmnopqrstuvwxyz0123456789ABCD'],
  ])('rejects a pasted %s key', async (_label, key) => {
    await writeConfig(dir, `  ai_provider: "claude"\n  model: "m"\n  api_key_env: "${key}"\n`)
    await expect(loadConfig(dir)).rejects.toThrow(/looks like an API key/)
  })

  test('rejects a syntactically impossible variable name', async () => {
    await writeConfig(dir, `  ai_provider: "openai"\n  model: "m"\n  api_key_env: "MY KEY"\n`)
    await expect(loadConfig(dir)).rejects.toThrow(/not a valid environment-variable name/)
  })

  test('accepts a proper variable name', async () => {
    await writeConfig(
      dir,
      `  ai_provider: "openai"\n  model: "gpt-4o-mini"\n  api_key_env: "OPENAI_API_KEY"\n`
    )
    const config = await loadConfig(dir)
    expect(config.agents.api_key_env).toBe('OPENAI_API_KEY')
  })

  test('accepts a config with no api_key_env at all (local Ollama)', async () => {
    await writeConfig(
      dir,
      `  ai_provider: "openai-compatible"\n  model: "llama3.2"\n  base_url: "http://localhost:11434/v1"\n`
    )
    const config = await loadConfig(dir)
    expect(config.agents.api_key_env).toBeUndefined()
  })

  test('accepts and preserves api_key_command', async () => {
    await writeConfig(
      dir,
      `  ai_provider: "openai"\n  model: "gpt-4o-mini"\n  api_key_env: "OPENAI_API_KEY"\n` +
        `  api_key_command: "op read op://Vault/openai/credential"\n`
    )
    const config = await loadConfig(dir)
    expect(config.agents.api_key_command).toBe('op read op://Vault/openai/credential')
  })
})

describe('getConfigDir', () => {
  let dir: string

  beforeEach(() => { dir = tmpDir() })
  afterEach(async () => { clearConfigCache(); await fs.remove(dir) })

  test('is null before a load and the config directory after', async () => {
    clearConfigCache()
    expect(getConfigDir()).toBeNull()

    await writeConfig(dir, `  ai_provider: "openai"\n  model: "gpt-4o-mini"\n`)
    await loadConfig(dir)

    // fs.realpath to survive macOS /var → /private/var symlinking.
    expect(await fs.realpath(getConfigDir() as string)).toBe(await fs.realpath(dir))
  })
})
