import { createHash } from 'node:crypto'
import * as git from '../git.js'
import { parseLevel } from '../attribution.js'
import { isAssisted } from '../../types/attribution.types.js'
import type { ContributorIdentity } from './ai-usage.report.js'
import { describeSources, type RepoSource } from './sources.js'

/**
 * Contributor activity, joined to attribution.
 *
 * Contributor data does not exist in `.aaid/state.json` — there is no per-person
 * record anywhere in aaid — so this is derived entirely from `git log` authors,
 * joined to the trailers on their commits.
 *
 * Identity handling is deliberately restrictive; see ADR-001. Aggregate is the
 * default because per-developer AI metrics tend to corrupt the dataset they are
 * drawn from, and naming individuals can carry works-council or GDPR duties.
 */

export interface ContributorRow {
  key: string
  commits: number
  insertions: number
  deletions: number
  assistedCommits: number
  firstCommit: string
  lastCommit: string
}

export interface ContributorsReport {
  identity: ContributorIdentity
  since?: string
  rows: ContributorRow[]
  totalCommits: number
  /** Number of distinct contributors, reported even when identities are hidden. */
  contributorCount: number
  /** Repositories read, when more than one. */
  coverage?: string
}

function pseudonym(email: string): string {
  return `contributor-${createHash('sha256').update(email.toLowerCase()).digest('hex').slice(0, 6)}`
}

export function buildContributorsReport(
  cwd: string,
  opts: { since?: string; until?: string; identity?: ContributorIdentity; sources?: RepoSource[] } = {}
): ContributorsReport {
  const identity = opts.identity ?? 'aggregate'
  // One person contributing to several service repositories is one contributor:
  // rows are keyed by identity, so their commits merge across sources naturally.
  const sources = opts.sources ?? [{ name: null, dir: cwd }]
  const commits = sources.flatMap(s =>
    git.logCommits(s.dir, { since: opts.since, until: opts.until })
  )

  // Distinct-contributor count is safe to report at every identity level: it is a
  // team-shape fact, not a per-person metric.
  const distinct = new Set(commits.map(c => (c.authorEmail || c.authorName).toLowerCase()))

  const buckets = new Map<string, ContributorRow>()

  for (const commit of commits) {
    const identifier = commit.authorEmail || commit.authorName
    const key =
      identity === 'named' ? (commit.authorName || identifier)
      : identity === 'pseudonymous' ? pseudonym(identifier)
      : 'all contributors'

    const row = buckets.get(key) ?? {
      key,
      commits: 0,
      insertions: 0,
      deletions: 0,
      assistedCommits: 0,
      firstCommit: commit.date,
      lastCommit: commit.date,
    }

    row.commits++
    row.insertions += commit.insertions
    row.deletions += commit.deletions
    if (isAssisted(parseLevel(commit.level))) row.assistedCommits++

    // git log is newest-first, so the earliest date seen last is the first commit.
    if (commit.date < row.firstCommit) row.firstCommit = commit.date
    if (commit.date > row.lastCommit) row.lastCommit = commit.date

    buckets.set(key, row)
  }

  return {
    identity,
    since: opts.since,
    rows: [...buckets.values()].sort((a, b) => b.commits - a.commits),
    totalCommits: commits.length,
    contributorCount: distinct.size,
    ...(opts.sources && opts.sources.length > 1
      ? { coverage: describeSources(opts.sources) }
      : {}),
  }
}

export function renderContributorsMarkdown(
  report: ContributorsReport,
  projectName: string
): string {
  const lines = [
    `# Contributors — ${projectName}`,
    '',
    `**Window:** ${report.since ?? 'all history'}  `,
    `**Commits:** ${report.totalCommits}  `,
    `**Contributors:** ${report.contributorCount}`,
    ...(report.coverage ? [`**Covers:** ${report.coverage}`] : []),
    '',
  ]

  if (report.totalCommits === 0) {
    lines.push('No commits in this window.', '')
    return lines.join('\n')
  }

  lines.push(
    '| Contributor | Commits | Insertions | Deletions | AI-assisted | Active |',
    '|---|--:|--:|--:|--:|---|'
  )
  for (const row of report.rows) {
    const assisted = row.commits > 0
      ? `${Math.round((row.assistedCommits / row.commits) * 100)}%`
      : '—'
    lines.push(
      `| ${row.key} | ${row.commits} | ${row.insertions.toLocaleString()} | ` +
      `${row.deletions.toLocaleString()} | ${assisted} | ` +
      `${row.firstCommit.slice(0, 10)} → ${row.lastCommit.slice(0, 10)} |`
    )
  }
  lines.push('')

  switch (report.identity) {
    case 'aggregate':
      lines.push(
        `> Figures are aggregated across all ${report.contributorCount} contributors. ` +
        'Per-person rows require setting `reports.contributor_identity` to `pseudonymous` or `named`.',
        ''
      )
      break
    case 'pseudonymous':
      lines.push(
        '> Contributors are pseudonymised. Identifiers are stable within this report and',
        '> carry no personal data, so the distribution is visible without naming anyone.',
        ''
      )
      break
    case 'named':
      lines.push(
        '> This report names individuals. Commit counts and lines changed are poor proxies',
        '> for contribution, and AI-assistance share is self-reported — neither is suitable',
        '> for performance assessment. In EU engagements, per-individual productivity',
        '> metrics can carry works-council consultation and GDPR purpose-limitation duties.',
        ''
      )
      break
  }

  return lines.join('\n')
}
