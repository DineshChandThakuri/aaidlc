import { z } from 'zod'
import { parseLevel } from '../attribution.js'
import { ASSISTANCE_LEVELS, LEVEL_PRECEDENCE } from '../../types/attribution.types.js'
import type { AssistanceLevel } from '../../types/attribution.types.js'
import type { RawCommit } from '../git.js'

/**
 * Branch-level attribution summary for a pull request.
 *
 * Exists as an independent layer because commit trailers do not always survive
 * the merge: a repository configured to squash-merge using only the PR title
 * discards the commit bodies, and with them every trailer. The PR body block and
 * labels are written where that setting cannot reach.
 */

/**
 * Canonical schema for the data block embedded in the PR body. Both the
 * human-readable table and any downstream consumer are derived from this one
 * object, so the two views cannot drift — the same approach as the
 * `<!-- roadmap-data -->` block in roadmap.md.
 */
export const prDataSchema = z.object({
  level: z.enum(ASSISTANCE_LEVELS as unknown as [AssistanceLevel, ...AssistanceLevel[]]),
  agents: z.array(z.string()),
  stories: z.array(z.string()),
  commits: z.object({
    total: z.number().int().min(0),
    attributed: z.number().int().min(0),
    unattributed: z.number().int().min(0),
    byLevel: z.record(z.number().int().min(0)),
  }),
  gates: z.record(z.string()),
  insertions: z.number().int().min(0),
  deletions: z.number().int().min(0),
  aaid_version: z.string(),
})

export type PrData = z.infer<typeof prDataSchema>

/**
 * Rolls a branch's commits into one PR-level claim.
 *
 * The PR takes the strongest level present: a branch containing one
 * agent-authored commit and nine human ones is not a human PR, and a reviewer
 * needs to know an agent wrote part of it.
 */
export function summarisePr(commits: RawCommit[], version: string): PrData {
  const byLevel: Record<string, number> = {}
  const agents = new Set<string>()
  const stories = new Set<string>()
  const gates: Record<string, string> = {}

  let attributed = 0
  let insertions = 0
  let deletions = 0

  for (const commit of commits) {
    insertions += commit.insertions
    deletions += commit.deletions

    const level = parseLevel(commit.level)
    if (level) {
      attributed++
      byLevel[level] = (byLevel[level] ?? 0) + 1
    }

    for (const agent of commit.agents.split(',').map(a => a.trim()).filter(Boolean)) {
      agents.add(agent)
    }
    if (commit.story.trim()) stories.add(commit.story.trim())

    // Latest commit wins per gate: git log is newest-first, so only record a
    // gate the first time it is seen.
    for (const entry of commit.gates.split(',').map(g => g.trim()).filter(Boolean)) {
      const [name, value] = entry.split('=')
      if (name && value && !(name in gates)) gates[name] = value
    }
  }

  const level = LEVEL_PRECEDENCE.find(l => (byLevel[l] ?? 0) > 0) ?? 'human'

  return {
    level,
    agents: [...agents].sort(),
    stories: [...stories].sort(),
    commits: {
      total: commits.length,
      attributed,
      unattributed: commits.length - attributed,
      byLevel,
    },
    gates,
    insertions,
    deletions,
    aaid_version: version,
  }
}

/** Label applied on hosts that support them. */
export function prLabel(level: AssistanceLevel): string {
  return `aaid:${level}`
}
