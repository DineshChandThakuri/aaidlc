import chalk from 'chalk'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface Hint {
  label: string
  cmd: string
  note?: string
}

interface HintConfig {
  heading: string
  hints: Hint[]
  tip?: string
}

// ---------------------------------------------------------------------------
// Suggestion convention (applies to CLI hints here AND chat templates)
// ---------------------------------------------------------------------------
// Every suggested next step must say WHERE to run it, and must never name a
// command that isn't registered.
//   • CLI hints (this file) lead with the `aaid …` form because the user is in
//     the terminal, and pair the `/aaid-…` chat alternative when one exists —
//     labelled `(CLI)` / `(chat)`.
//   • Chat templates lead with the `/aaid-…` command and mark CLI-only steps
//     "(CLI, in terminal)".
// Actions with no chat equivalent (index, gate, restructure) are CLI-only by
// design (mechanical, not AI) — always shown with an explicit terminal note.

// ---------------------------------------------------------------------------
// Hint definitions — keyed by workflow context
// ---------------------------------------------------------------------------

const HINTS: Record<string, (meta: Record<string, string>) => HintConfig> = {

  // ── Planning phase ─────────────────────────────────────────────────────────

  'pm-requirements': () => ({
    heading: 'requirements generated',
    hints: [
      { label: 'BRD (CLI)',         cmd: 'aaid run pm --task brd' },
      { label: 'BRD (chat)',        cmd: '/aaid-brd',              note: 'Claude Code / Copilot' },
      { label: 'PRD (CLI)',         cmd: 'aaid run pm --task prd' },
      { label: 'Skip to backlog',   cmd: 'aaid run pm --task backlog', note: 'if you have enough context' },
    ],
  }),

  'pm-brd': () => ({
    heading: 'BRD generated',
    hints: [
      { label: 'PRD (CLI)',         cmd: 'aaid run pm --task prd' },
      { label: 'PRD (chat)',        cmd: '/aaid-prd',              note: 'Claude Code / Copilot' },
      { label: 'Backlog (CLI)',     cmd: 'aaid run pm --task backlog' },
    ],
  }),

  'pm-prd': () => ({
    heading: 'PRD generated',
    hints: [
      { label: 'Review PRD (CLI)',  cmd: 'aaid review prd' },
      { label: 'Review PRD (chat)', cmd: '/aaid-review prd',       note: 'adversarial pass before backlog' },
      { label: 'Backlog (CLI)',     cmd: 'aaid run pm --task backlog' },
      { label: 'SRS (CLI)',         cmd: 'aaid run pm --task srs', note: 'if formal spec needed' },
    ],
  }),

  'pm-srs': () => ({
    heading: 'SRS generated',
    hints: [
      { label: 'Backlog (CLI)',     cmd: 'aaid run pm --task backlog' },
      { label: 'Design (CLI)',      cmd: 'aaid run designer', note: 'UX/UI spec before architecture' },
      { label: 'Design (chat)',     cmd: '/aaid-design',      note: 'Claude Code / Copilot' },
    ],
  }),

  'pm-backlog': () => ({
    heading: 'backlog generated — all stories in sprint-status.yaml',
    hints: [
      { label: 'Review backlog',    cmd: 'aaid review backlog',   note: 'or /aaid-review backlog in chat' },
      { label: 'Design (CLI)',      cmd: 'aaid run designer',     note: 'UX/UI spec before architecture' },
      { label: 'Design (chat)',     cmd: '/aaid-design',          note: 'Claude Code / Copilot' },
    ],
    tip: 'Open aaid_artifacts/sprint-status.yaml to review all epics and stories',
  }),

  'pm-gtm': () => ({
    heading: 'GTM strategy generated',
    hints: [
      { label: 'Backlog (CLI)',     cmd: 'aaid run pm --task backlog', note: 'if not done yet' },
      { label: 'Backlog (chat)',    cmd: '/aaid-backlog',          note: 'Claude Code / Copilot' },
      { label: 'Design (CLI)',      cmd: 'aaid run designer',      note: 'UX/UI spec before architecture' },
    ],
  }),

  'designer': () => ({
    heading: 'design spec complete — hand off to architecture',
    hints: [
      { label: 'Review design',     cmd: 'aaid review design',    note: 'or /aaid-review design in chat' },
      { label: 'Architecture (CLI)',cmd: 'aaid run architect' },
      { label: 'Architecture (chat)',cmd: '/aaid-architecture',   note: 'Claude Code / Copilot' },
    ],
    tip: 'The architect consumes the design spec — run architecture next, then plan a sprint',
  }),

  'pm-project-plan': () => ({
    heading: 'project plan generated',
    hints: [
      { label: 'Roadmap (chat)',    cmd: '/aaid-roadmap',        note: 'visual timeline derived from this plan' },
      { label: 'Roadmap (CLI)',     cmd: 'aaid run pm --task roadmap' },
      { label: 'Requirements (CLI)',cmd: 'aaid run pm --task requirements' },
      { label: 'Requirements (chat)',cmd: '/aaid-requirements',   note: 'Claude Code / Copilot' },
      { label: 'Backlog (CLI)',     cmd: 'aaid run pm --task backlog' },
    ],
  }),

  'pm-roadmap': () => ({
    heading: 'roadmap generated — markdown gantt + standalone HTML timeline',
    hints: [
      { label: 'Open the HTML',     cmd: 'aaid_artifacts/planning/roadmap/roadmap.html', note: 'print → save as PDF to share' },
      { label: 'Review roadmap',    cmd: 'aaid review roadmap',   note: 'or /aaid-review roadmap in chat' },
      { label: 'Re-render (no AI)', cmd: 'aaid roadmap',          note: 'after hand-editing dates in the yaml block' },
      { label: 'Plan Sprint 01',    cmd: 'aaid sprint plan' },
    ],
    tip: 'Dates live in the roadmap-data yaml block inside roadmap.md — edit there, then run `aaid roadmap` to redraw both views',
  }),

  'migrate': () => ({
    heading: 'artifacts generated — prime context, then plan',
    hints: [
      { label: 'Build codebase map', cmd: 'aaid index',        note: 'CLI — sets agent context + cuts token usage' },
      { label: 'Baseline quality',   cmd: 'aaid gate run all', note: 'CLI' },
      { label: 'Plan sprint (chat)', cmd: '/aaid-sprint-plan', note: 'Claude Code / Copilot' },
      { label: 'Plan sprint (CLI)',  cmd: 'aaid sprint plan' },
    ],
    tip: 'Review the generated requirements / architecture / backlog first — they are an AI-inferred starting point',
  }),

  'architect': () => ({
    heading: 'architecture complete — planning phase done',
    hints: [
      { label: 'Review arch (CLI)', cmd: 'aaid review architecture' },
      { label: 'Review arch (chat)',cmd: '/aaid-review architecture', note: 'catch design gaps first' },
      { label: 'Plan Sprint 01',    cmd: 'aaid sprint plan' },
      { label: 'Review status',     cmd: 'aaid status' },
    ],
    tip: 'Run `aaid review architecture` to catch design issues, then `aaid sprint plan`',
  }),

  // ── Sprint & story lifecycle ───────────────────────────────────────────────

  'sprint-plan': () => ({
    heading: 'sprint activated — start the first story',
    hints: [
      { label: 'Start story (CLI)', cmd: 'aaid story start STORY-001' },
      { label: 'Sprint board (chat)',cmd: '/aaid-sprint-board',   note: 'Claude Code / Copilot' },
      { label: 'View progress',     cmd: 'aaid sprint progress' },
    ],
  }),

  'sprint-complete': () => ({
    heading: 'sprint closed — plan the next sprint',
    hints: [
      { label: 'Plan next sprint',  cmd: 'aaid sprint plan' },
      { label: 'Velocity history',  cmd: 'aaid sprint velocity' },
    ],
    tip: 'Remaining backlog stories are ready for the next sprint',
  }),

  'story-start': (meta) => ({
    heading: `${meta.storyId ?? 'story'} started — run the dev agent`,
    hints: [
      { label: 'Dev agent',         cmd: `aaid run dev --story ${meta.storyId ?? 'STORY-ID'}` },
      { label: 'In chat',           cmd: '/aaid-dev-story', note: 'Claude Code / Copilot' },
    ],
  }),

  'dev-story': (meta) => ({
    heading: `${meta.storyId ?? 'story'} implemented — run quality gates`,
    hints: [
      { label: 'All gates',         cmd: 'aaid gate run all' },
      { label: 'Generate tests',    cmd: '/aaid-generate-tests', note: 'in Claude Code chat first' },
    ],
    tip: 'Story is in-review. Gates must pass before moving to QA',
  }),

  'gate-pass-all': () => ({
    heading: 'all gates passed — ready for QA',
    hints: [
      { label: 'QA agent',          cmd: 'aaid run qa' },
      { label: 'Security agent',    cmd: 'aaid run security' },
      { label: 'Code review',       cmd: '/aaid-review-code', note: 'in chat' },
    ],
  }),

  'run-qa': (_meta) => ({
    heading: 'QA complete — run security check',
    hints: [
      { label: 'Security agent',    cmd: 'aaid run security' },
      { label: 'Security gate',     cmd: 'aaid gate run security-scan' },
    ],
  }),

  'run-security': (meta) => ({
    heading: 'security check done — mark story done',
    hints: [
      { label: 'Mark done',         cmd: `aaid story done ${meta.storyId ?? 'STORY-ID'}` },
      { label: 'Review code first', cmd: '/aaid-review-code', note: 'optional PM sign-off in chat' },
    ],
  }),

  'story-done-more': (meta) => ({
    heading: 'story done — start the next one',
    hints: [
      { label: 'Start next (CLI)',  cmd: `aaid story start ${meta.nextStoryId ?? 'STORY-ID'}` },
      { label: 'Implement (chat)',  cmd: '/aaid-dev-story',       note: 'Claude Code / Copilot' },
      { label: 'Sprint board',      cmd: 'aaid sprint status' },
      { label: 'Daily standup',     cmd: 'aaid standup' },
    ],
  }),

  'story-done-sprint-complete': () => ({
    heading: 'all sprint stories done — close the sprint',
    hints: [
      { label: 'Complete sprint',   cmd: 'aaid sprint complete' },
      { label: 'View velocity',     cmd: 'aaid sprint velocity' },
    ],
    tip: 'Run `aaid sprint complete` to calculate velocity and close the sprint',
  }),

  'story-blocked': (meta) => ({
    heading: `${meta.storyId ?? 'story'} blocked — investigate before continuing`,
    hints: [
      { label: 'See all blockers',  cmd: 'aaid standup' },
      { label: 'Defer instead',     cmd: `aaid sprint defer ${meta.storyId ?? 'STORY-ID'} "reason"` },
    ],
    tip: 'Fix the blocker then run `aaid story start` to resume',
  }),

  // ── QA automation ──────────────────────────────────────────────────────────

  'test-plan': (meta) => ({
    heading: `${meta.storyId ?? 'story'} test plan ready — automate or execute`,
    hints: [
      { label: 'Automate (chat)',   cmd: `/aaid-automate ${meta.storyId ?? 'STORY-ID'}`, note: 'turns E2E cases into tagged Playwright specs' },
      { label: 'QA dashboard',      cmd: 'aaid qa-automation status' },
      { label: 'Unit tests (chat)', cmd: '/aaid-generate-tests' },
    ],
    tip: 'No automation suite yet? Run `aaid qa-automation setup` once',
  }),

  'qa-setup': () => ({
    heading: 'QA automation suite ready',
    hints: [
      { label: 'Automate a story',  cmd: '/aaid-automate STORY-ID', note: 'Claude Code / Copilot' },
      { label: 'Run smoke suite',   cmd: 'aaid qa-automation run --smoke' },
      { label: 'QA dashboard',      cmd: 'aaid qa-automation status' },
    ],
    tip: 'Start your app, copy .env.example → .env with your BASE_URL, then automate your first story',
  }),

  // ── DevOps ─────────────────────────────────────────────────────────────────

  'run-devops': () => ({
    heading: 'devops pipeline configured',
    hints: [
      { label: 'Sprint status',     cmd: 'aaid sprint status' },
      { label: 'Close sprint',      cmd: 'aaid sprint complete', note: 'if all stories done' },
    ],
  }),

  // ── Attribution & reporting ────────────────────────────────────────────────

  commit: (meta) => ({
    heading: `committed as ${meta.level ?? 'attributed'}`,
    hints: [
      { label: 'Open a PR (CLI)',   cmd: 'aaid pr --push' },
      { label: 'Open a PR (chat)',  cmd: '/aaid-pr',                    note: 'Claude Code / Copilot' },
      { label: 'Commit more (CLI)', cmd: 'aaid commit --all' },
      { label: 'AI usage report',   cmd: 'aaid report ai-usage --since 30d' },
    ],
    tip: 'Plain `git commit` is attributed too — the prepare-commit-msg hook stamps it silently',
  }),

  pr: (meta) => ({
    heading: `${meta.noun ?? 'pull request'} open — ${meta.level ?? 'attributed'}`,
    hints: [
      { label: 'Refresh after commits', cmd: 'aaid pr --update', note: 'restates the attribution block' },
      { label: 'AI usage report',   cmd: 'aaid report ai-usage --since 30d' },
      { label: 'Gate health',       cmd: 'aaid report gates' },
      { label: 'Reports (chat)',    cmd: '/aaid-report',                note: 'Claude Code / Copilot' },
    ],
    tip: 'Re-run `aaid pr --update` after pushing more commits so the block matches the branch',
  }),

  'report-ai-usage': () => ({
    heading: 'AI usage report written',
    hints: [
      { label: 'Group by month',    cmd: 'aaid report ai-usage --group-by month' },
      { label: 'Group by story',    cmd: 'aaid report ai-usage --group-by story' },
      { label: 'Export for a dashboard', cmd: 'aaid report ai-usage --format csv --stdout' },
      { label: 'Gate health',       cmd: 'aaid report gates' },
      { label: 'All reports (chat)',cmd: '/aaid-report',                note: 'Claude Code / Copilot' },
    ],
    tip: 'Needs no API key — safe to run in CI across every repo',
  }),

  'report-gates': () => ({
    heading: 'gate health report written',
    hints: [
      { label: 'Re-run a gate',     cmd: 'aaid gate run code-standards', note: 'CLI, in terminal' },
      { label: 'AI usage report',   cmd: 'aaid report ai-usage --since 30d' },
      { label: 'All reports (chat)',cmd: '/aaid-report',                 note: 'Claude Code / Copilot' },
    ],
  }),

  'report-exec': () => ({
    heading: 'status summary written',
    hints: [
      { label: 'Share it',          cmd: '/aaid-publish',               note: 'render to HTML for a client' },
      { label: 'Sprint detail',     cmd: 'aaid report sprint' },
      { label: 'Gate detail',       cmd: 'aaid report gates' },
      { label: 'AI usage detail',   cmd: 'aaid report ai-usage --since 30d' },
    ],
    tip: 'Composes the other reports, so no number here can disagree with its detail report',
  }),

  'report-sprint': () => ({
    heading: 'sprint report written',
    hints: [
      { label: 'Velocity',          cmd: 'aaid report velocity' },
      { label: 'Flow / cycle time', cmd: 'aaid report flow' },
      { label: 'Sprint board (chat)', cmd: '/aaid-sprint-board',        note: 'Claude Code / Copilot' },
      { label: 'Update a story',    cmd: '/aaid-story-update',          note: 'Claude Code / Copilot' },
    ],
  }),

  'report-backlog': () => ({
    heading: 'backlog report written',
    hints: [
      { label: 'Groom it (chat)',   cmd: '/aaid-backlog-groom',         note: 'Claude Code / Copilot' },
      { label: 'Plan a sprint',     cmd: 'aaid sprint plan',            note: 'CLI, in terminal' },
      { label: 'Velocity',          cmd: 'aaid report velocity' },
    ],
    tip: 'Unestimated stories are excluded from every points total — groom them before planning',
  }),

  'report-velocity': () => ({
    heading: 'velocity report written',
    hints: [
      { label: 'Flow / cycle time', cmd: 'aaid report flow' },
      { label: 'Sprint detail',     cmd: 'aaid report sprint' },
      { label: 'Status summary',    cmd: 'aaid report exec' },
    ],
  }),

  'report-flow': () => ({
    heading: 'flow report written',
    hints: [
      { label: 'Velocity',          cmd: 'aaid report velocity' },
      { label: 'Status summary',    cmd: 'aaid report exec' },
      { label: 'AI usage',          cmd: 'aaid report ai-usage --since 90d' },
    ],
    tip: 'The 85th percentile is the honest number to commit to, not the median',
  }),

  'report-contributors': () => ({
    heading: 'contributors report written',
    hints: [
      { label: 'AI usage',          cmd: 'aaid report ai-usage --since 90d' },
      { label: 'Status summary',    cmd: 'aaid report exec' },
    ],
    tip: 'Aggregate by default — set reports.contributor_identity to break it down',
  }),
}

// ---------------------------------------------------------------------------
// Renderer
// ---------------------------------------------------------------------------

export function printWorkflowHint(
  context: string,
  meta: Record<string, string> = {}
): void {
  const factory = HINTS[context]
  if (!factory) return

  const config = factory(meta)
  const sep = chalk.dim('─'.repeat(58))

  process.stdout.write(`\n  ${sep}\n`)
  process.stdout.write(
    `  ${chalk.bold.cyan('Next')}  ${chalk.dim(config.heading)}\n`
  )
  process.stdout.write(`  ${sep}\n`)

  for (const h of config.hints) {
    const note = h.note ? chalk.dim(`  — ${h.note}`) : ''
    process.stdout.write(
      `  ${chalk.dim('→')} ${chalk.white(h.label.padEnd(22))} ${chalk.cyan(h.cmd)}${note}\n`
    )
  }

  if (config.tip) {
    process.stdout.write(`\n  ${chalk.dim(config.tip)}\n`)
  }

  process.stdout.write('\n')
}
