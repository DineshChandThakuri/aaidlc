/**
 * AI-assistance attribution. See docs/adr/ADR-001-ai-assistance-attribution.md.
 *
 * The level names and trailer keys in this file are PUBLIC API — third-party
 * dashboards parse them out of commit messages. Renaming one silently breaks
 * every consumer, so treat changes here as breaking changes.
 */

/**
 * How much of a commit an AI produced. Deliberately four levels rather than a
 * boolean: "an agent wrote 800 lines" and "a human wrote everything and aaid ran
 * the lint gate" are not the same claim, and conflating them makes the resulting
 * metric unable to answer whether AI-assisted code is better or worse.
 */
export type AssistanceLevel =
  /** An aaid agent produced the code, under gates. */
  | 'agent-authored'
  /** A human drove an AI in chat; no aaid agent ran. */
  | 'agent-assisted'
  /** A human wrote it; aaid gates or `aaid review` ran over it. */
  | 'agent-reviewed'
  /** aaid is installed and nothing ran. Stamped explicitly, never omitted. */
  | 'human'

export const ASSISTANCE_LEVELS: readonly AssistanceLevel[] = [
  'agent-authored',
  'agent-assisted',
  'agent-reviewed',
  'human',
] as const

/** Ordered most-to-least AI involvement; used when a commit matches several. */
export const LEVEL_PRECEDENCE: readonly AssistanceLevel[] = ASSISTANCE_LEVELS

export const LEVEL_DESCRIPTIONS: Record<AssistanceLevel, string> = {
  'agent-authored': 'an aaid agent produced the code, under gates',
  'agent-assisted': 'a human drove an AI in chat; no aaid agent ran',
  'agent-reviewed': 'a human wrote it; aaid gates or review ran over it',
  'human':          'aaid is installed; nothing ran',
}

/** Trailer keys. PUBLIC API — see the file header. */
export const TRAILER_KEYS = {
  level:   'AAID-Level',
  agents:  'AAID-Agents',
  story:   'AAID-Story',
  gates:   'AAID-Gates',
  version: 'AAID-Version',
  coauthor: 'Co-Authored-By',
} as const

/** Everything stamped onto a single commit. */
export interface Attribution {
  level: AssistanceLevel
  /** Agent names that contributed, e.g. ['dev','qa']. Empty for human/reviewed. */
  agents: string[]
  storyId?: string
  /** Gate name → 'pass' | 'fail' | a numeric string such as coverage percentage. */
  gates: Record<string, string>
  /** aaid version that produced the attribution. */
  version: string
  /**
   * Agent harnesses whose tool writes are in this commit, e.g. ['claude-code'].
   *
   * Display only — deliberately NOT a trailer. The trailer keys are public API
   * that third-party dashboards parse, and `AAID-Agents` means aaid agent names
   * (`dev`, `qa`). A harness is a different kind of thing, and adding a key is a
   * compatibility event; showing it at the prompt costs nothing.
   */
  chatSources?: string[]
  /** Staged paths the agent-write ledger accounts for. Display only. */
  chatFiles?: string[]
}

/** One commit's worth of parsed attribution, as read back out of git log. */
export interface CommitAttribution {
  sha: string
  authorName: string
  authorEmail: string
  date: string
  subject: string
  /** Undefined when the commit carries no AAID-Level trailer (pre-instrumentation). */
  level?: AssistanceLevel
  agents: string[]
  storyId?: string
  insertions: number
  deletions: number
}

export function isAssistanceLevel(value: string): value is AssistanceLevel {
  return (ASSISTANCE_LEVELS as readonly string[]).includes(value)
}

/** True for levels that represent AI involvement of any kind. */
export function isAssisted(level: AssistanceLevel | undefined): boolean {
  return level !== undefined && level !== 'human'
}
