import { validateApiKeyEnv, cloudSyncWarning } from '../core/api-key.js'

describe('validateApiKeyEnv', () => {
  test('accepts a proper variable name', () => {
    expect(validateApiKeyEnv('OPENAI_API_KEY')).toBe(true)
  })

  test('accepts blank — a local openai-compatible endpoint needs no key', () => {
    expect(validateApiKeyEnv('')).toBe(true)
    expect(validateApiKeyEnv('   ')).toBe(true)
  })

  test.each([
    ['OpenAI project', 'sk-proj-8jx8W0Dw4wkarVXnxJnXwN4MLBSc3hajbMTzVl3yBpHKGOhtsXUEOqM16kzd7'],
    ['Anthropic',      'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789-AA'],
    ['Google',         'AIzaSyD-abcdefghijklmnopqrstuvwxyz01234567'],
  ])('rejects a pasted %s key with an explanation', (_label, key) => {
    const result = validateApiKeyEnv(key)
    expect(typeof result).toBe('string')
    expect(result as string).toMatch(/API key itself, not a variable name/)
    expect(result as string).toMatch(/NAME of the environment variable/)
  })

  test('rejects a key pasted with stray whitespace', () => {
    expect(typeof validateApiKeyEnv('  sk-proj-abcdefghijklmnopqrstuvwxyz0123  ')).toBe('string')
  })

  test('rejects an impossible variable name with a different message', () => {
    const result = validateApiKeyEnv('MY KEY')
    expect(result).toMatch(/letters, digits and underscores/)
  })

  test('never echoes the pasted key back to the terminal', () => {
    const key = 'sk-proj-8jx8W0Dw4wkarVXnxJnXwN4MLBSc3hajbMTzVl3yBpHKGOhtsXUEOqM16kzd7'
    expect(validateApiKeyEnv(key) as string).not.toContain(key)
  })
})

describe('cloudSyncWarning', () => {
  test.each([
    ['c:\\Users\\me\\OneDrive\\Desktop\\proj', 'OneDrive'],
    ['/Users/me/Dropbox/work/proj', 'Dropbox'],
    ['/Users/me/Google Drive/proj', 'Google Drive'],
    ['/Users/me/Library/Mobile Documents/iCloud Drive/proj', 'iCloud Drive'],
  ])('flags %s', (dir, provider) => {
    const warning = cloudSyncWarning(dir)
    expect(warning).toContain(provider)
    expect(warning).toMatch(/Keep API keys out of it/)
  })

  test('is silent for an ordinary path', () => {
    expect(cloudSyncWarning('d:\\work\\proj')).toBeNull()
    expect(cloudSyncWarning('/home/me/src/proj')).toBeNull()
  })

  test('matches case-insensitively', () => {
    expect(cloudSyncWarning('c:\\users\\me\\onedrive\\proj')).toContain('OneDrive')
  })
})
