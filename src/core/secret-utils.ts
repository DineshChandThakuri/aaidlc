/**
 * Secret detection and redaction.
 *
 * Deliberately dependency-free and imported by config-loader, so it must never
 * import anything from core/ itself (that would create a cycle).
 */

/**
 * Key prefixes for the providers aaid supports, plus the common
 * openai-compatible vendors people point `base_url` at.
 */
const SECRET_PREFIXES = [
  'sk-',      // OpenAI (legacy), OpenRouter, many compatible vendors
  'sk-ant-',  // Anthropic
  'sk-proj-', // OpenAI project-scoped
  'AIza',     // Google
  'gsk_',     // Groq
  'xai-',     // xAI
  'hf_',      // Hugging Face
  'r8_',      // Replicate
]

/**
 * Longest plausible environment-variable name. Real names are short
 * (`ANTHROPIC_API_KEY` is 17); API keys are not.
 */
const MAX_ENV_NAME_LENGTH = 40

/** True when a string looks like an API key rather than a variable name. */
export function looksLikeSecret(value: string): boolean {
  const v = value.trim()
  if (!v) return false
  if (SECRET_PREFIXES.some(p => v.startsWith(p))) return true
  if (v.length > MAX_ENV_NAME_LENGTH) return true
  return false
}

/** True when a string is a syntactically valid environment-variable name. */
export function isValidEnvVarName(value: string): boolean {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(value.trim())
}

/**
 * Masks a known secret to `sk-proj-…kzd7` — enough for the user to identify
 * which key to revoke in their provider dashboard, not enough to use it.
 */
export function maskSecret(value: string): string {
  const v = value.trim()
  if (v.length <= 12) return '[redacted]'
  return `${v.slice(0, 8)}…${v.slice(-4)}`
}

/**
 * Matches key-shaped tokens anywhere in free text. The prefixes contain only
 * letters, digits, `-` and `_`, none of which are regex metacharacters outside
 * a character class, so they need no escaping.
 */
const SECRET_PATTERN = new RegExp(
  `(${SECRET_PREFIXES.join('|')})[A-Za-z0-9_-]{8,}`,
  'g'
)

/**
 * Scrubs key-shaped tokens out of arbitrary text before it is logged or thrown.
 * Used on subprocess stderr, which we do not control.
 */
export function redactAll(text: string): string {
  return text.replace(SECRET_PATTERN, '[redacted]')
}

/**
 * Finds key-shaped tokens in text, returned masked so callers can report a hit
 * without printing the credential. Used to scan staged files before a commit.
 */
export function findSecrets(text: string): string[] {
  const hits = text.match(SECRET_PATTERN)
  if (!hits) return []
  return [...new Set(hits)].map(maskSecret)
}
