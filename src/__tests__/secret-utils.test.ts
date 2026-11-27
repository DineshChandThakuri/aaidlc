import { looksLikeSecret, isValidEnvVarName, maskSecret, redactAll } from '../core/secret-utils.js'

// Realistically-shaped keys per provider. Values are fabricated, not live.
const REAL_SHAPED_KEYS = [
  ['OpenAI project', 'sk-proj-8jx8W0Dw4wkarVXnxJnXwN4MLBSc3hajbMTzVl3yBpHKGOhtsXUEOqM16kzd7'],
  ['OpenAI legacy',  'sk-1234567890abcdefghijklmnopqrstuvwxyzABCD'],
  ['Anthropic',      'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789-AA'],
  ['Google',         'AIzaSyD-abcdefghijklmnopqrstuvwxyz01234567'],
  ['Groq',           'gsk_abcdefghijklmnopqrstuvwxyz0123456789ABCD'],
  ['xAI',            'xai-abcdefghijklmnopqrstuvwxyz0123456789ABCD'],
  ['Hugging Face',   'hf_abcdefghijklmnopqrstuvwxyz0123456789ABCD'],
  ['Replicate',      'r8_abcdefghijklmnopqrstuvwxyz0123456789ABCD'],
] as const

const VALID_ENV_NAMES = [
  'OPENAI_API_KEY',
  'ANTHROPIC_API_KEY',
  'GOOGLE_API_KEY',
  'GROQ_API_KEY',
  'MISTRAL_API_KEY',
  'ACME_CLIENT_OPENAI_KEY_2',
  '_PRIVATE_KEY',
  'lowercase_key_name',
]

describe('looksLikeSecret', () => {
  test.each(REAL_SHAPED_KEYS)('detects a %s key', (_label, key) => {
    expect(looksLikeSecret(key)).toBe(true)
  })

  test.each(VALID_ENV_NAMES.map(n => [n]))('accepts the variable name %s', name => {
    expect(looksLikeSecret(name)).toBe(false)
  })

  test('detects a key pasted with surrounding whitespace', () => {
    expect(looksLikeSecret('  sk-proj-abcdefghijklmnopqrstuvwxyz0123456789  ')).toBe(true)
  })

  test('treats any over-long value as a secret, even with no known prefix', () => {
    expect(looksLikeSecret('a'.repeat(41))).toBe(true)
    expect(looksLikeSecret('a'.repeat(40))).toBe(false)
  })

  test('blank is not a secret — it is a legitimate no-key-needed answer', () => {
    expect(looksLikeSecret('')).toBe(false)
    expect(looksLikeSecret('   ')).toBe(false)
  })
})

describe('isValidEnvVarName', () => {
  test.each(VALID_ENV_NAMES.map(n => [n]))('%s is valid', name => {
    expect(isValidEnvVarName(name)).toBe(true)
  })

  test.each([
    ['MY KEY'],           // whitespace
    ['MY-KEY'],           // hyphen
    ['2FA_KEY'],          // leading digit
    ['KEY$'],             // punctuation
    ['op read op://x'],   // a command, not a name
    [''],
  ])('%s is invalid', name => {
    expect(isValidEnvVarName(name)).toBe(false)
  })
})

describe('maskSecret', () => {
  test('keeps enough for dashboard identification and no more', () => {
    const key = 'sk-proj-8jx8W0Dw4wkarVXnxJnXwN4MLBSc3hajbMTzVl3yBpHKGOhtsXUEOqM16kzd7'
    const masked = maskSecret(key)
    expect(masked).toBe('sk-proj-…kzd7')
    expect(masked).not.toContain('W0Dw4wka')
    expect(masked.length).toBeLessThan(20)
  })

  test('reveals nothing about a short value', () => {
    expect(maskSecret('sk-short')).toBe('[redacted]')
  })
})

describe('redactAll', () => {
  test('scrubs a key out of subprocess-style output', () => {
    const key = 'sk-proj-abcdefghijklmnopqrstuvwxyz0123456789'
    const text = `error: token ${key} was rejected by the vault`
    const scrubbed = redactAll(text)
    expect(scrubbed).not.toContain(key)
    expect(scrubbed).toContain('[redacted]')
    expect(scrubbed).toContain('was rejected by the vault')
  })

  test('scrubs every key in a multi-key blob', () => {
    const text = REAL_SHAPED_KEYS.map(([, k]) => k).join(' and ')
    const scrubbed = redactAll(text)
    for (const [, key] of REAL_SHAPED_KEYS) {
      expect(scrubbed).not.toContain(key)
    }
  })

  test('leaves ordinary text untouched', () => {
    const text = 'set OPENAI_API_KEY in your environment first'
    expect(redactAll(text)).toBe(text)
  })
})
