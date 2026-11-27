# Changelog

All notable changes to aaidlc are documented here.

Format follows [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).
Versioning follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [2.2.0] — 2026-08-25

### Added — reports understand a workspace

Until now a git-derived report read exactly one repository: whichever one the cwd
sat in. That is the right answer for a single repo and for a monorepo, where every
service shares one history. It was no answer at all in a **polyrepo workspace**,
where `aaid.config.yaml` sits at a root with no `.git` and each service is its own
repository — `aaid report ai-usage` there simply refused to run.

Reports now resolve a **set** of repositories:

```bash
aaid report ai-usage                      # workspace root → every service
aaid report ai-usage --group-by service   # the per-service split, one table
aaid report ai-usage --app backend        # just that service
cd backend && aaid report ai-usage        # same, if you are already there
```

`--app` is available on `ai-usage`, `contributors` and `exec`.

**Resolution is deliberately non-interactive.** Reports are advertised as
deterministic and CI-safe — that is the reason they need no API key — so a picker
at the workspace root would turn `aaid report ai-usage` into something that hangs
or exits in a pipeline. The root defaults to *every* service, the same way
`aaid context export` defaults to all apps in a non-TTY shell.

Three rules decide the set, and they are shared by all three reports so none of
them can disagree about what "this project" means:

- **Inside a repository** → that repository, workspace or not. Anything else would
  silently widen the scope of a command run somewhere specific.
- **`--app <name>`** → that service. Rejected outside workspace mode, and an
  unknown name lists what is available rather than failing blankly.
- **At a workspace root with no repository** → every configured app that is a git
  repository *in its own right*. An app whose repo root lies above it is a monorepo
  subdirectory sharing the root's history; including it would count the same
  commits once per service.

### Added — `--group-by service`

Joins `level | author | month | story`. Shows where assistance is concentrated
across a product:

```
| Group      | Commits | Insertions | Deletions | AI-assisted | Gate pass |
| `backend`  |       3 |          3 |         0 |   33% (1/3) |     —     |
| `frontend` |       2 |          2 |         0 |   50% (1/2) |     —     |
```

### Added — reports state what they covered

A figure spanning several repositories is unreadable without knowing which. When
more than one is read, the document carries a provenance line:

```
**Commits analysed:** 5
**Covers:** 2 services — backend, frontend
```

Absent for a single repository, where it would be noise.

### Changed

- `aaid report exec` at a workspace root now **computes** its AI section from every
  service instead of reporting "not measured" — the 2.1.1 message remains for a
  location with genuinely no history to read.
- Contributors merge across services by identity, so one person working in three
  repositories is one row rather than three. **Note:** the merge key is the git
  author identity, so someone committing under different emails per repository
  appears more than once. No mapping is built.
- New `core/reports/sources.ts` (`resolveRepoSources`, `describeSources`).
  `buildAiUsageReport` and `buildContributorsReport` accept `sources`; omitting it
  keeps the previous single-repo behaviour exactly, so every existing caller and
  test is unaffected.
- Commits from separate repositories are **not** de-duplicated. Separate histories
  are separate work; an identical SHA across two of them would be a coincidence.
- Test suite 317 (+13), including monorepo-vs-polyrepo discrimination and the
  path-comparison case below.

### Fixed — a Windows path comparison that matched nothing

The first cut of the resolver compared `repoRoot(dir)` against a hand-normalised
`dir`. `git rev-parse --show-toplevel` prints forward slashes, but `repoRoot` runs
the result through `path.normalize`, which converts them to **backslashes** on
Win32 — so the comparison was never true and every configured app was silently
skipped, reporting "no git repositories found" in a workspace that had two.

Both sides now go through `path.resolve`, compared case-insensitively where the
filesystem is. Caught by running it, not by reading it.

### Known limits

- The rollup reads repositories **sequentially**. Fine for the handful of services
  a workspace usually holds; a very large workspace will feel it.
- `--app` accepts one name. `--app a,b` and `--all-apps` exist on
  `aaid context export` but not here.
- `aaid report gates` and the tracking reports remain workspace-level already, since
  they read `state.json` beside the config rather than git.
- Output still lands in the **invoking directory's** `aaid_artifacts/reports/`. A
  rollup run from the workspace root is written there, not distributed per service.

---

## [2.1.1] — 2026-08-25

Both fixes are polyrepo-workspace bugs — a workspace root holding
`aaid.config.yaml` with no `.git` of its own, and each service a separate
repository one level down. Single-repo and monorepo projects are unaffected by
either.

### Fixed — chat attribution was silently invisible in a polyrepo workspace

The 2.0.0 agent-write ledger resolved its location as "the git repository root".
The writer and the reader do not run from the same place, and in a polyrepo they
resolve differently:

- `aaid note-write` is fired by a Claude Code hook, whose cwd is wherever the
  session was opened — the **workspace root**, which has no `.git`, so it fell
  back to that directory and wrote `<workspace>/.aaid/agent-writes.jsonl`.
- Attribution runs inside `git commit`, whose cwd is the **service repository**,
  so it looked for `<workspace>/<service>/.aaid/agent-writes.jsonl` — a file that
  never existed.

Genuinely agent-written commits were therefore stamped `AAID-Level: human`, with
no error and no warning. Worse than the gap 2.0.0 set out to close, because it
looked like it was working.

The ledger now resolves against the **config directory** — the one anchor both
sides can see, since `aaid.config.yaml` sits at the workspace root and
cosmiconfig searches upward from anywhere inside it. Falling back to the git root
keeps single-repo projects, where the two have always coincided, byte-identical.

Path matching needed no change: `intersects` already matches on suffix, so a
ledger entry of `backend/src.ts` matches a staged path of `src.ts` inside the
service repo.

**Existing polyrepo projects need nothing.** The ledger is local evidence and
gitignored; the next agent write lands in the right place. Commits already
stamped `human` are not revisited — the trailer is the durable record, and
rewriting history to correct a label would be a worse trade than an
under-reported week.

### Fixed — `aaid report exec` silently dropped its AI section

The section rendered only when there were commits to describe, so at a polyrepo
workspace root — where no repository exists to read — it vanished entirely. No
error, no note, and a footer still reading *"Generated from `state.json` and git
history… AI-assistance attribution is self-reported"*.

That is the page described as *one page for a steering meeting*. A silently
missing section reads as **no AI was used**, which is a different and much worse
claim than **this could not be measured from here** — and it is the reading a
client would take.

`ExecReport.ai` gains `available`, and the section is now always emitted:

- **Not a repository** → states plainly that the figures could not be derived,
  that this reflects no data rather than no AI use, and gives the way out
  (`cd <service> && aaid report exec`).
- **A repository with no commits in the window** → says so.
- **Otherwise** → unchanged.

A measurement gap is deliberately **not** added to the Risks list. Risks are
things wrong with the project; a caveat about the report is not one, and blurring
that would stop a clean project from ever reporting an empty risk list.

### Changed

- New `ledgerRoot(startDir, configDir)` in `core/agent-writes.ts`; `note-write`
  loads config before resolving so `getConfigDir()` is populated. A project with
  no config still works via the git-root fallback.
- Test suite 304 (+6), including the polyrepo write-here-read-there case that
  should have caught this. Every test written for 2.0.0 assumed a single
  repository, which is precisely why the mismatch shipped.
- One 2.0.0 test asserted the old exec behaviour (`not.toContain('## AI
  assistance')`) and now asserts the opposite.

### Still open

Reports remain **single-repository**. At a polyrepo workspace root the
`state.json`-derived reports (sprint, backlog, velocity, flow, gates) work,
because state lives beside the config; the git-derived ones (`ai-usage`,
`contributors`) do not, and must be run from inside a service. There is no
cross-service rollup and no `--app` flag on `aaid report`. Aggregation is the
next piece of work, not part of this patch.

---

## [2.1.0] — 2026-08-24

Two gaps found by actually using the reports rather than testing them. Both sat in
the reporting path, and both quietly emptied the metric the suite exists for.

### Fixed — `aaid gate run` recorded nothing

Gate results were persisted in exactly one place: the `aaid run <agent>` orchestrator.
A standalone `aaid gate run all` computed every result and threw it away.

The consequence ran the whole length of the chain. No gate results in `state.json`
meant no `AAID-Gates` trailer on the commit, which meant a permanently blank
**Gate pass** column in `aaid report ai-usage` and nothing for `aaid report gates`
to show. Anyone working in chat mode — never invoking `aaid run` — could gate every
commit they made and still see an empty column, which is the one column the report
exists to fill: *counting AI commits is easy, saying whether they hold up is the
question a CTO actually asks.*

`aaid gate run` now writes gate history. So does the pre-commit hook, which runs
`code-standards --staged` and `security-scan --staged` on every commit, so the
common path contributes evidence without anyone opting in.

- **Failures are recorded too.** A report that only ever saw passes would make the
  gate-pass rate meaningless.
- **A recording failure never fails the run.** It warns and moves on: the exit code
  must keep reflecting the gates, not the state write.
- **`GateResult` gains `scope: 'full' | 'staged'`.** A staged run inspected only the
  files about to be committed — the right evidence for *that commit*, but silent
  about the rest of the repository. Recording it unmarked would let a partial scan
  be read later as a full-repo pass. Absent on results written before 2.1.0.

Ordering still matters, and now pays off: run gates **before** committing. The
`AAID-Gates` trailer only picks up results recorded after HEAD, so gating afterwards
attaches them to your next commit instead.

### Fixed — `--group-by author|month|story` reported no AI assistance

`aaid report ai-usage --group-by author` returned commits, insertions, deletions and
gate-pass — and no AI-assisted column at all. Grouping by level worked only because
there the level *is* the row; switching the grouping collapsed that dimension into
the key and nothing replaced it. The report named for AI assistance stopped
reporting any.

It was worse than the author case suggested. `--group-by month` gave commit volume
per month but **not AI share over time**, which is the most useful trend in the
suite and the one you would reach for to show adoption. `--group-by story` could not
say which stories were AI-heavy.

`LevelStats` gains `assisted`, and a non-level grouping now renders:

```
| Group | Commits | Insertions | Deletions | AI-assisted | Gate pass |
|---|--:|--:|--:|--:|--:|
| `DCT`        | 22 | 23,157 | 686 | 9% (2/22) | 94% |
| `Amit Joshi` |  1 |     22 |   0 | 0% (0/1)  |  —  |
```

- **The count is shown beside the percentage.** `9% (2/22)` cannot be misread the
  way a bare `9%` can, and on a small group it makes the sample size impossible to
  overlook.
- **The denominator is every commit in the group, unattributed included.** That
  reads low on a repository with history predating instrumentation — which is the
  honest reading. Narrowing the denominator to attributed commits would report a
  share of a sample while looking like a share of the work.
- **An unattributed commit is not counted as assisted.** Absence of a trailer is not
  evidence of a human, and counting it either way overstates something.
- **The level view is unchanged** — the column would restate the row.
- CSV output gains `assisted_commits`. JSON output carries `assisted` per group.
  A consumer reading positionally will need updating; one reading by name will not.

### Changed

- New `assistedColumn` renderer alongside `gateColumn`; `emptyStats` seeds `assisted`.
- Gate history is written once after the run rather than per gate, so a multi-gate
  `run all` takes a single state mutation.
- Test suite 298 (+4). The CSV header assertion changed with the new column.

### Known limits

- Gate results are keyed by gate name, so the latest run replaces the previous one.
  A commit's trailer captures whatever was current when it was made; the state file
  is not a history of every run.
- A `scope: 'staged'` result still contributes to the gate-pass rate in reports on
  equal footing with a full run. Distinguishing them in the report is not built —
  the field exists so that it can be, without another migration.
- `aaid report contributors` computes its AI-assisted share independently of
  `ai-usage`. Both now show one, and the two agree, but they remain separate code
  paths rather than one.

---

## [2.0.0] — 2026-08-23

### Added — chat-mode attribution is observed, not declared

1.13.0 could detect `agent-authored` (an `aaid run` recorded which files it wrote) and `agent-reviewed` (gates ran). It could never detect `agent-assisted`, because Claude Code editing your files leaves no aaid agent run behind. That level had to be *declared* with `--level` — and the `prepare-commit-msg` hook has no way to declare anything, so **every commit made with plain `git commit`, from an IDE git panel, or from a GUI client silently under-reported chat work as `human`.**

For teams whose AI usage is mostly chat rather than `aaid run`, that was not a partial number. It was a wrong one.

A **Claude Code `PostToolUse` hook** now records every agent file write to an append-only ledger at `.aaid/agent-writes.jsonl`, and attribution joins those paths to the staged set exactly as it already joins `filesTouched` from agent runs:

```
Attribution

  level    agent-assisted  — a human drove an AI in chat; no aaid agent ran
  via      claude-code  — 2 staged files written by the agent
           src/orders.ts
           src/orders.test.ts
```

No flag typed, nothing remembered. Because both `aaid commit` and `aaid attribute` resolve through the same `detectAttribution`, **a plain `git commit` now reports `agent-assisted` too** — the level it structurally could not reach before.

### Added — the hook ships with the repo

Unlike `.git/hooks/prepare-commit-msg`, which git never transmits by clone or pull, this hook lives in `.claude/settings.json` — an ordinary repo file. Commit it once and a teammate who clones the project has chat attribution working without installing anything. That closes the gap where a fresh clone produced unattributed commits until someone remembered to run an install command.

- `aaid init` installs it alongside the slash commands.
- `aaid attribute --install-hook` installs it into an existing project, together with the git hook.
- Existing `.claude/settings.json` files are **merged, never rewritten**. Your permissions, env vars and your own hooks are preserved. A file that cannot be parsed is reported and left completely untouched rather than replaced — silently dropping someone's permissions block would be a far worse bug than a missing hook.

### Added — `aaid note-write`

The command the hook calls. It reads the `PostToolUse` payload from stdin and appends one line to the ledger. Two rules follow from running inside the user's editing session, and they override everything else: it **always exits 0**, and it is **silent on the happy path**. A recording failure that breaks the session — or makes the agent's own edit look failed — is far worse than an unlabelled commit. Stdin reads are capped at two seconds so a hook can never hang a tool call.

`aaid note-write --path <file> --print` records a write directly, for verifying the wiring.

### Changed — how the level is resolved

Precedence is unchanged in spirit, with chat evidence inserted where it belongs: **`agent-authored` → `agent-assisted` → `agent-reviewed` → `human`**, matching `LEVEL_PRECEDENCE`. An `aaid run` outranks a chat write on the same file: it is the stronger claim, and it is the one that ran under gates.

- Chat evidence is resolved **before** the state check, so it still counts when `.aaid/state.json` is missing or unreadable.
- An explicit `--level` still wins over everything. Declaring `human` clears the agent list but **keeps the observed evidence visible**, so you can see what aaid would have chosen and why.
- Only `Edit`, `Write`, `MultiEdit` and `NotebookEdit` are matched. `Read`, `Grep` and `Glob` are deliberately absent: asking an agent a question about your code is not authorship of it.
- `Attribution` gains display-only `chatSources` and `chatFiles`. **No new trailer key.** The trailer keys are public API that third-party dashboards parse, `AAID-Agents` means aaid agent names (`dev`, `qa`), and a harness is a different kind of thing — adding a key is a compatibility event, while showing it at the prompt costs nothing.
- New `core/agent-writes.ts` (ledger) and `core/agent-hook.ts` (installer); new `aaid note-write`. `.aaid/agent-writes.jsonl` is added to `.gitignore` seeding — local evidence, like `state.json`. The commit trailer remains the durable record.
- No new runtime dependencies. Test suite 294 (+24).

### Why this is 2.0.0

No CLI flag was removed, no trailer key was renamed, and nothing a dashboard parses has changed shape. The major bump is about **the data, not the API**: commits that this repo would previously have reported as `human` are now reported as `agent-assisted`, so figures either side of the upgrade are not comparable.

A report window spanning the upgrade date will show a jump in AI-assisted share that is an **instrumentation artifact, not a change in behaviour**. Anyone reading a 90-day trend across it will misread adoption. Note the upgrade date, or scope reports to one side of it.

### Known limits

- **Claude Code only.** Cursor, Windsurf and Copilot expose no equivalent hook, so work done in those tools still needs `aaid commit --level agent-assisted`. On the plain `git commit` path there is no override at all, so those users remain where 1.15.0 left them.
- **File-level, not proportional.** If an agent writes a file and you then rewrite half of it by hand, the commit is still `agent-assisted` and its full churn counts at that level. Per-line provenance would need the agent's exact inserted ranges tracked through rebases, squashes and formatters, which destroy the mapping — the honest granularity is per-commit.
- **One narrow false positive remains.** If an agent edits a file, you discard the change, and **no commit of anything happens in between** before you hand-edit that same file, the stale ledger entry is still ahead of HEAD and will report `agent-assisted`. Any commit advances HEAD and retires it, so the exposure is limited to the current uncommitted working session. The HEAD-date cutoff is what makes the common case correct: once the agent's work is committed, a later hand-edit of the same file correctly reports `human`.
- **The ledger grows unboundedly.** One line per agent write, parsed in full on each attribution. Harmless for years at realistic write volumes; compaction is not built.
- Attribution remains **self-reported and bypassable** — the ledger is a file on the developer's machine. This raises the floor from "wrong by accident" to "wrong on purpose", which is a real improvement and still **not audit-grade**. Third-party attestation from the git host or model provider remains the upgrade path, and does not exist as a product.

---

## [1.15.0] — 2026-08-20

### Fixed — agents produced output that was never written to disk

Two related bugs meant most of CLI mode silently discarded its own work.

**`aaid run pm --task requirements` wrote no file.** It was the only PM strategy with no `artifactKind` and no write call: it returned its content, the CLI printed `PM task "requirements" complete`, and nothing reached `aaid_artifacts/`. `PLANNING_FILENAMES` had no `requirements` entry either, so a write would have thrown. This is step 1 of the flow `aaid init` prints, so every CLI user hit it. Requirements now land in `planning/requirements/requirements.md` — the same path the `/aaid-requirements` chat command has always used.

**`aaid run <agent>` wrote nothing for any non-PM agent.** `runAgent` never constructed an `ArtifactManager` at all, so `architect`, `designer`, `qa`, `security`, `reviewer`, `docs` and `devops` all reported success while writing nothing. Each now has a home:

| Agent | Artifact |
|---|---|
| `designer` | `planning/design/design.md` |
| `architect` | `planning/architecture/architecture.md` |
| `qa` | `planning/test-strategy/test-strategy.md` |
| `security` | `planning/threat-model/threat-model.md` |
| `reviewer` | `planning/code-review/code-review.md` |
| `docs` | `planning/documentation/documentation.md` |
| `devops` | `planning/deployment/deployment.md` |

All are versioned like every other planning artifact, so re-running snapshots the previous copy into `versions/`. Each run now prints the path it wrote.

**Silent success is no longer possible.** A PM task that declares an artifact but writes no file now fails with a bug report request rather than printing `complete`. `aaid run dev` without `--story` has no artifact home, so it says so explicitly and points at `aaid run dev --story <ID>` instead of implying it did something.

`full-discovery` needed no separate fix — it delegates to the requirements, competitor-analysis and GTM strategies, so fixing requirements fixed its first phase too.

### Added — the rest of the report suite

Six more reports, all mechanical projections of `.aaid/state.json` and `git log`: **no model call, no API key**, deterministic, CI-safe. Written to `aaid_artifacts/reports/<name>-<date>.md`.

```bash
aaid report                 # picker, now 8 reports, each with its direct command
aaid report exec            # one page for a steering meeting
aaid report sprint          # active sprint, or --sprint <id> for a past one
aaid report backlog         # stories by epic, unestimated work called out
aaid report velocity        # delivered points per completed sprint
aaid report flow            # cycle time — median, 85th percentile, in flight
aaid report contributors    # commit activity joined to AI attribution
```

**`exec` composes the others** rather than recomputing anything, so no figure on the summary can disagree with the detailed report it came from. Its risk section is derived only from recorded data — active gate bypasses, failing gates, blocked stories, overdue sprints, unestimated scope, unattributed commits. When nothing qualifies it says "none identified from the recorded data" instead of padding the page.

### Added — reports that admit what they cannot tell you

This is the part worth reading. Several of these metrics are routinely presented with more confidence than the data supports, so each refuses to:

- **Velocity** needs 3 completed sprints. Below that it prints the sprint history and states plainly that these are "history, not a forecast", and renders no trend line. A trend computed from two points invites a decision the data cannot support. A trend appears only at 4+ sprints, comparing the last two against the earlier ones.
- **Backlog** counts unestimated open stories separately and says they are "absent from every points total above and from velocity" — because they are, and a scope number that quietly excludes work is worse than no number.
- **Flow** leads with the **85th percentile**, not the median, and explains why: the median is what half of stories beat, the 85th is what you can commit to. Under 5 completed stories it labels the figures indicative.
- **Contributors** defaults to aggregate. In `named` mode the report itself carries the warning that commit counts and lines changed are poor proxies for contribution, that AI-assistance share is self-reported, and that per-individual productivity metrics can carry works-council and GDPR obligations in EU engagements.

### Changed

- `ArtifactKind` gains `requirements`, `test-strategy`, `threat-model`, `code-review`, `documentation`, `deployment`, each with a `PLANNING_FILENAMES` entry.
- New `core/reports/tracking.reports.ts` (sprint, backlog, velocity, flow), `contributors.report.ts`, `exec.report.ts`.
- Contributor data is derived from `git log` authors joined to trailers — there is no per-person record anywhere in `state.json`, so it cannot come from state.
- `aaid report` subcommands share one error wrapper and one state-report runner rather than six near-identical bodies.
- `/aaid-report` lists all eight reports and carries interpretation guidance per report — including not to extrapolate velocity, to quote the 85th percentile rather than the median, and not to push for per-person data.
- `/aaid-help` gains the six new CLI rows. Next-step hints added for each report.
- Note: `aaid sprint velocity` (prints) and `aaid report velocity` (writes an artifact, with the meaningfulness guard) both exist. The report is the one to use for anything shared.
- No new runtime dependencies. Test suite 270 (+45).

### Known limits

- The new agent artifact locations are new paths. Existing projects will simply start populating them; nothing is migrated because nothing was ever written there.
- `docs` and `devops` agents write a single markdown artifact containing what is often multi-file output (README, API reference, Dockerfile). Splitting that into real files remains the job of `/aaid-generate-docs` and `/aaid-publish`.
- Velocity and flow read `storyPoints` and `completedAt`. Projects that never estimate, or that mark stories done without a completion date, will see gaps — reported as gaps rather than as zeroes.

---

## [1.14.0] — 2026-08-20

### Added — `aaid pr` and `/aaid-pr`: attribution that survives the merge

1.13.0 put attribution on commits. That is the durable layer, but it has one hole: a repository configured to **squash-merge using only the PR title discards every commit body**, and every trailer with it. This release writes the same information where that setting cannot reach — the request description and a label.

```bash
aaid pr --push              # open a request for the current branch
aaid pr --dry-run           # show the title, description and label, then stop
aaid pr --update            # refresh the block after pushing more commits
aaid pr --base develop --draft --no-labels
```

The description carries a human-readable table plus a hidden canonical data block — the same pattern as `<!-- roadmap-data -->` in `roadmap.md`, so the table a reviewer reads and the data a dashboard scrapes are generated from one zod-validated object and cannot drift:

```markdown
### 🤖 AAID assistance

| | |
|---|---|
| **Level** | `agent-authored` — an aaid agent produced the code, under gates |
| **Agents** | dev, qa |
| **Stories** | STORY-042 |
| **Gates** | code-standards ✓ · test-coverage 87 |
| **Commits** | 1 of 2 attributed |

<!-- aaid-pr-data … -->
```

**A branch takes the strongest level present, not the most common.** One `agent-authored` commit among nine human ones is not a human pull request, and a reviewer needs to know an agent wrote part of it. Precedence: `agent-authored` → `agent-assisted` → `agent-reviewed` → `human`.

Commits with no trailer are reported as **unattributed** in the body rather than silently counted as human, so the claim stays honest about branches that predate instrumentation.

### Added — four host adapters, each speaking its own dialect

| Host | Driven via | Labels | Vocabulary |
|---|---|---|---|
| GitHub | `gh pr create` | yes | pull request |
| GitLab | `glab mr create` | yes | **merge request** |
| Azure DevOps | `az repos pr create` | yes (tags) | pull request |
| Bitbucket | — | **none exist** | pull request |

The host is detected from the git remote. aaid shells out to the host's own CLI and never handles a host token itself, so auth stays wherever it was already configured.

`aaid pr` says "merge request" on GitLab, because calling it a PR there marks the tool as a tourist. Bitbucket has no official CLI and **no PR labels at all**; rather than pretend, the command prints the description and a create-request link. The same fallback covers a host CLI that simply is not installed — with an install hint and a working link, so the run is still useful.

Azure remote URLs are translated properly: `git@ssh.dev.azure.com:v3/org/project/repo` becomes `https://dev.azure.com/org/project/_git/repo` (the `_git` segment and the host both differ from the ssh form), and the legacy `vs-ssh.visualstudio.com` form is handled too.

`gh` rejects the whole call when a label does not yet exist rather than creating it; the GitHub adapter detects that, retries without labels, and reports the `gh label create` command to run once.

### Changed

- `git.ts` gains `defaultBaseBranch()` (via `origin/HEAD`, falling back through main/master/develop/trunk), `hasUpstream()`, `commitsInRange()` (preferring the remote-tracking base, since the local copy may be stale), `pushCurrentBranch()` and `remoteWebUrl()`.
- New `core/pr/` — `pr-summary.ts` (zod schema + branch roll-up), `pr-body.ts` (render / upsert / parse the block), `host-adapter.ts` (the four adapters).
- `aaid pr` confirms before acting. Opening a request is outward-facing — it notifies reviewers and, on a client repository, is visible to the client — so it always asks unless given `--yes`, and refuses to prompt in a non-TTY rather than hanging.
- Re-running is safe: `upsertPrSection` replaces a previous block instead of stacking a second one, and rebuilds it if someone hand-deleted the data comment.
- Guards: detached HEAD, being on the target branch already, no commits ahead of the target, and no upstream (with `--push` offered rather than pushing silently).
- Chat commands: **42** (+1 — `/aaid-pr`). `/aaid-help` and `/aaid-tutorial` updated; `aaid commit` now suggests `aaid pr` as the next step.
- No new runtime dependencies. Test suite 225 (+32).

### Verification note

The adapters' argv construction, vocabulary, label handling and URL building are unit-tested, and the **fallback path is verified end-to-end** on GitHub, GitLab, Azure DevOps and Bitbucket remotes. The live `gh` / `glab` / `az` calls were **not** exercised — none of those CLIs is installed on the development machine. First real use against a host should be with `--dry-run`, then a throwaway branch.

### Known limits

- Squash-merge still discards commit trailers; that is precisely why this layer exists. The description block and label survive it, but per-commit history does not — check the repository's merge settings before relying on commit-level numbers.
- A PR description is editable by anyone with write access, so like the trailers it is **self-reported, not audit-grade**.
- `aaid report` does not yet read PR bodies; it still derives everything from commit trailers. Reading the block back (`parsePrData` exists and is tested) is available for whatever consumes it next.

---

## [1.13.0] — 2026-08-20

### Added — AI-assistance attribution on every commit

Organisations now have to report how much of their merged code was AI-assisted, and — the question that actually matters — whether AI-touched code passes quality gates as often as hand-written code. aaid already recorded every agent run and every gate result in `.aaid/state.json`; 1.13.0 projects that onto commits.

Every commit carries an assistance **level**, not a boolean. `AI-assisted: yes/no` conflates "an agent wrote 800 lines" with "a human wrote everything and aaid ran the lint gate", and so cannot answer the quality question:

| Level | Meaning |
|---|---|
| `agent-authored` | An aaid agent produced the code, under gates |
| `agent-assisted` | A human drove an AI in chat; no aaid agent ran |
| `agent-reviewed` | A human wrote it; aaid gates or review ran over it |
| `human` | aaid is installed; nothing ran |

Recorded as git trailers, which are host-agnostic, survive rebase and cherry-pick, need no API token, and are parsed natively by git:

```
AAID-Level: agent-authored
AAID-Agents: dev,qa
AAID-Story: STORY-042
AAID-Gates: code-standards=pass,test-coverage=87
AAID-Version: 1.13.0
Co-Authored-By: AAID dev agent <aaid+dev@aaid.dev>
```

The human stays the commit **author**; the agent is a co-author, so blame and accountability remain with a person. `human` is stamped explicitly rather than omitted — silence is ambiguous between "a human wrote this" and "this repo is not instrumented", and every percentage depends on telling those apart.

### Added — `aaid commit` and `/aaid-commit`, with consent

Consent applies to **staging**, not to labelling. Deciding what enters a commit is a human decision and is always confirmed; recording that an agent touched those files is an observation and is never prompted.

`aaid commit` shows the staged set with per-file line counts, lists what is being left out, scans for credentials, prints the attribution it will apply, and asks. `--dry-run` shows everything and stops. `--all` stages the working tree *after* showing the list. `--level` declares a level explicitly, which is how chat mode reports `agent-assisted` — that level cannot be inferred, since Claude Code editing files leaves no aaid agent run behind.

The staged-file scan reuses the 1.12.0 secret detection: it flags key-shaped content, credential-bearing filenames (`.env`, `id_rsa`, `*.pem`, `.npmrc`, …) and suspiciously large files. Credentials are reported masked. **`--yes` does not override a secret finding** — `git add -A` is how keys reach repositories, and the consent step is the last point where a human can see it before it becomes permanent history.

### Added — `prepare-commit-msg` hook, so coverage is complete

Plain `git commit` is attributed too. This is a second hook, separate from `pre-commit`, because pre-commit cannot modify the commit message.

Automatic stamping is deliberate: a metric that only counts commits made through `aaid commit` is a *wrong* percentage, not a partial one. The hook is silent, always exits 0, and never prompts — it runs without a TTY under GUI clients, IDE git panels and scripted commits, where a prompt would hang. Merges, squashes and templates are skipped. Trailer insertion is idempotent, so amending does not duplicate, and lands above git's comment block and above the `commit.verbose` scissors line rather than inside the diff.

Installed by `aaid init` alongside the pre-commit hook. Existing projects: `aaid attribute --install-hook`.

### Added — `aaid report`, mechanical and CI-safe

Reports are projections of `state.json` and `git log`: **no model call, no API key**, deterministic, safe to run across every repo in an organisation. Output goes to `aaid_artifacts/reports/<name>-<date>.md`, with the date in the filename so re-running is idempotent rather than churning a timestamp line.

- **`aaid report`** — interactive picker that also prints each report's direct command, so users graduate from the menu to muscle memory. Non-TTY prints the list and exits rather than hanging in CI.
- **`aaid report ai-usage`** — commits, insertions and **gate-pass rate per level**. That last column is the point: anyone can count AI commits, this says whether they hold up. `--group-by level|month|story|author`, `--format md|json|csv`, `--since 30d|2026-01-01`, `--until`, `--stdout`.
- **`aaid report gates`** — latest result per gate plus the **bypass audit trail** from `gate_bypasses[]`, which has always been recorded and never surfaced. Active bypasses are called out: a gate with a live bypass is not being enforced, whatever its last result says.
- **`aaid report list`** — the menu, non-interactively.

Commits with no `AAID-Level` trailer are counted as **unattributed and excluded** from the assisted share, not silently counted as human — so the headline number is honest about how much of the history predates instrumentation.

### Added — `reports.contributor_identity`, aggregate by default

```yaml
reports:
  contributor_identity: aggregate    # aggregate | pseudonymous | named
```

`--group-by author` refuses to run under `aggregate` and explains why. Per-developer AI metrics tend to corrupt the dataset they draw from — people who know they are measured strip trailers, use `--no-verify`, or route trivial work through an agent — which destroys the org-level numbers that are actually useful. Naming individuals can also trigger works-council consultation and GDPR purpose-limitation duties in EU engagements. `pseudonymous` gives the distribution shape (concentrated in two people, or spread across twelve?) without naming anyone; `named` remains available where a client requires it.

### Changed

- `PhaseResult` gains `filesTouched?: string[]` and `storyId?: string`. Without the file list a commit could only claim agent runs by time window, which misattributes when someone runs an agent and then commits unrelated work. Entries written before 1.13.0 have no list and fall back to time-window matching.
- `ArtifactManager` funnels every write through `recordWrite()`, with `takeWrittenPaths()` draining the list for the state history entry, and `noteWrite()` for files written outside it (the dev agent writes source and test files straight to disk).
- New `core/git.ts` (execFile-based, never a shell — repo filenames are untrusted input), `core/attribution.ts`, `core/attribution-hook.ts`, `core/staged-scan.ts`, `core/version.ts`, `core/reports/`.
- `secret-utils` gains `findSecrets()`, returning masked matches for the staged-file scan.
- `aaid_artifacts/reports/` added to `ensureStructure`.
- Chat commands: **41** (+2 — `/aaid-commit`, `/aaid-report`). One `/aaid-report` dispatcher taking `$ARGUMENTS` rather than one command per report — the palette is already large, and eight more would make it unnavigable. `/aaid-help` gains an "Attribution & Reporting" section; `/aaid-tutorial` covers committing in both tracks.
- No new runtime dependencies. Test suite 193 (+57).

### Known limits — documented, not implied away

- **Squash-merge configured to use the PR title only discards trailers at merge.** The PR body block and labels that survive it are 1.14.0.
- **Attribution is self-reported** and therefore bypassable (`--no-verify`, hand-written trailers). Sound for engineering metrics and trend lines; **not** audit-grade. A verified check from the git host is the upgrade path, and is not built.
- Trailers deliberately carry agent names, story IDs and gate results only — never prompt content. Commit messages are permanent and often public, and prompts can contain client-confidential context.
- An older globally-installed `aaid` with a newer hook simply does not stamp; the hook's `|| true` means the commit still succeeds.

---

## [1.12.0] — 2026-07-28

### Added — secret-manager support for API keys (`agents.api_key_command`)

Set `api_key_command` to any command that prints your API key, and aaid uses its stdout instead of requiring the key on disk or in a global environment variable:

```yaml
agents:
  api_key_env: "OPENAI_API_KEY"
  api_key_command: "op read op://Vault/openai/credential"
```

Works with 1Password (`op`), HashiCorp Vault, `az keyvault secret show`, `aws secretsmanager get-secret-value`, and `gcloud secrets versions access` — no per-vendor integration. Consulted only when the environment variable is unset, so it costs nothing when a key is already present. stdin is inherited so a CLI that prompts for biometric or SSO auth works; stdout is captured and never logged; stderr is redacted before surfacing. Best fit for consultancies where each client project uses a different key.

### Added — `.env` support, read-only

aaid now reads the API key from a `.env` beside `aaid.config.yaml`. It never creates or writes the file, and extracts only the single variable it needs rather than loading the file into `process.env` — so subprocesses spawned by gates (eslint, jest, playwright, semgrep) don't inherit every secret in it. Warns when it finds a key in a `.env` that git would commit.

Key resolution order is now: environment variable → `.env` → `api_key_command`. The real environment always wins, so CI needs no files.

### Fixed — `api_key_env` no longer accepts the API key itself

The init prompt read *"Environment variable for API key:"* with `OPENAI_API_KEY` pre-filled, which was ambiguous enough that users pasted the key. That wrote a live credential into `aaid.config.yaml` — a tracked file — and then failed at run time with the confusing `Missing API key. Set the sk-proj-… environment variable.`

- The prompt now reads **"Name of the environment variable holding your API key (the NAME, not the key)"** and rejects a pasted key in place, explaining the difference. Detects OpenAI, Anthropic, Google, Groq, xAI, Hugging Face and Replicate key shapes, plus any value too long to be a variable name.
- `loadConfig` applies the same check to every command, so configs written by earlier versions or copied from a teammate fail loud rather than silently. The error masks the key (`sk-proj-…kzd7`), gives the two-line repair, and says to revoke it.
- Init prints a **"Where to put your API key"** section covering all three routes, with the platform-correct `SetEnvironmentVariable` / `export` command. It also warns when the project sits in a cloud-synced folder (OneDrive, Dropbox, iCloud), where a `.env` would be replicated into cloud version history.
- Generated configs and `templates/aaid.config.yaml` now carry an inline comment on the field.

### Changed — key handling centralised

New `src/core/api-key.ts` (`resolveApiKey`, `apiKeyHelp`, `setEnvVarHint`) is the only place a credential enters the process; `createAIClient` resolves once and hands the value to the provider clients, which no longer read `process.env` themselves. `ClaudeClient`, `OpenAIClient` and `GeminiClient` constructors now take a resolved key rather than a variable name. New dependency-free `src/core/secret-utils.ts` provides `looksLikeSecret` / `isValidEnvVarName` / `maskSecret` / `redactAll`. `.gitignore` seeding covers `.env` and `.env.*` alongside `.aaid/state.json`. `getConfigDir()` exported from `config-loader` so project-relative files resolve against the config root, not `process.cwd()` (matters in polyrepo workspaces). No new runtime dependencies.

Test suite 136 (+80).

---

## [1.11.0] — 2026-07-27

### Added — visual roadmap derived from the project plan (`/aaid-roadmap`, `aaid run pm --task roadmap`)

Planning produced tables; nothing put them on a time axis. The **roadmap** is a new planning deliverable that projects `project-plan.md` onto one — as a Now/Next/Later horizon view, a Mermaid gantt, and a standalone HTML timeline. It is strictly *derived*: every date, phase, milestone, owner and dependency traces back to the plan, and anything inferred is marked as such under a **Provenance** section.

- **New chat command `/aaid-roadmap`** — reads the project plan, asks seven **optional, skippable** refinement questions in one batch (anchor date, horizon, axis granularity, swimlanes, audience, fixed external dates, brand colours), then writes both files. Workspace-aware: a Step 0 scope picker chooses between a product-wide roadmap at the workspace root and a per-service one. Falls back to PRD/BRD/requirements/backlog — with every date marked `low` confidence — when no plan exists, and offers to generate the plan first instead.
- **New PM task `aaid run pm --task roadmap`** (alias `timeline`) — the non-interactive twin. Reads `project-plan.md` (plus PRD/BRD/backlog as supporting context), anchors relative durations ("Weeks 1–4", "Sprint 1–3") to today's date, and derives horizons: within 90 days → `now`, 90–180 → `next`, beyond → `later`.
- **Two files, one source of truth.** `roadmap.md` carries a canonical `roadmap-data` YAML block; both the Mermaid gantt inside it and the whole of `roadmap.html` are rendered from that block **in code**, so the views cannot drift and the gantt is always syntactically valid. Written to `aaid_artifacts/planning/roadmap/{roadmap.md, roadmap.html}` with the standard `versions/` snapshot on overwrite.
- **`roadmap.html` is self-contained** — no CDN Mermaid, no web fonts, no scripts. Bars are positioned as CSS percentages of the window, overlapping work in a track stacks onto sub-rows, milestones sit on a diamond rail (critical path in the risk colour, `low` confidence dashed), and there is a today line plus print rules so browser → Print → Save as PDF produces a shareable document offline.
- **New CLI command `aaid roadmap`** — re-renders both views from the YAML block with **no model call and no API key**. Dates slip constantly; redrawing a timeline should not cost a generation. Hand-edit the block, run `aaid roadmap`, both views update. `--app <name>` scopes it to a workspace service.
- **Reviewable:** `aaid review roadmap` / `/aaid-review roadmap` — and `aaid review project-plan`, which was missing from the reviewable-artifact list.
- Invalid data fails loudly with the exact schema issues listed, rather than writing a roadmap whose two views disagree. Unquoted YAML dates (which is how anyone actually writes them) are coerced from parsed `Date` values back to `YYYY-MM-DD`.
- Test suite: 56 tests (24 new, covering extraction, defaults, clamping, gantt syntax, sub-row stacking, HTML escaping, and the degenerate zero-length window).

---

## [1.10.0] — 2026-07-22

### Added — Principal Product Designer agent + `design` SDLC phase

A specialized **UI/UX designer agent** now sits between requirements and architecture in the pipeline. It turns product requirements into an implementable design specification the architect and developers build against.

- **New agent `designer`** (`aaid run designer` / `/aaid-design`) — a Principal Product Designer producing a 9-section spec: UX strategy & design principles, personas & user journeys (Mermaid), information architecture & navigation map, key screens & wireframes, interaction & state design, design-system foundations (tokens + component inventory), a WCAG 2.1 AA accessibility specification, responsive/breakpoint behavior, and architecture/dev handoff notes.
- **New `design` phase** runs after requirements/discovery and before architecture. `aaid run all` executes it automatically; downstream agents (architect, dev, qa, reviewer, docs) now receive the design spec as prior context.
- **Design artifact** is written to `aaid_artifacts/planning/design/design.md` and surfaces in `aaid status`, the live context file, and the context-export pack.
- **New chat command `/aaid-design`** (Claude Code + Copilot) with interview → spec → save → handoff flow, added to the recommended new-project flow.
- Reviewable via `aaid review design` / `/aaid-review design`.

### Added — `ux-review` quality gate

A dedicated blocking gate for the `design` phase that verifies the spec actually documents what downstream phases depend on: **accessibility (WCAG 2.1 AA)**, a design system (tokens + component inventory), explicit UI states (empty/loading/error/success/disabled), wireframes, and responsive behavior. Configurable via `gates.ux_review` (with `require_accessibility`). Run standalone with `aaid gate run ux-review`.

---

## [1.9.1] — 2026-07-13

### Fixed — config discovery in polyrepo workspaces (gates no longer fail with "No aaid.config.yaml found")

In a **polyrepo** workspace — where `aaid.config.yaml` lives at the workspace root and each service is its own git repo one level below — running any command from inside a service (most visibly the **pre-commit hook**, which must `cd` to the service's own repo root) failed with:

```
✖ Gate run failed
  ✗ No aaid.config.yaml found. Run `aaid init` to scaffold your configuration.
```

Root cause: cosmiconfig v9 changed its default so `search()` **no longer walks up the directory tree** — it inspects only the starting directory and stops at the first `.git` / `package.json` boundary. Since a service repo has its own `.git`, discovery stopped there and never reached the workspace-root config. This affected every polyrepo commit (the message appeared once per gate), and any `aaid` command run from a subdirectory.

Fix: `loadConfig` now passes `searchStrategy: 'global'` to cosmiconfig, restoring the upward directory-tree search. A command run from inside a service now correctly finds the workspace-root `aaid.config.yaml`. Single-app and monorepo projects are unaffected (the config was already in the search path).

---

## [1.9.0] — 2026-07-13

### Fixed — `/aaid-generate-docs` is now workspace-aware

Previously `/aaid-generate-docs` always wrote to the workspace-root `aaid_artifacts/` (and root `README.md` / `CHANGELOG.md` / `CONTRIBUTING.md`), even in a workspace — so a service's own API reference, overview, or component docs couldn't be generated into that service, and there was no way to say "document the backend" vs "document the whole product." (`/aaid-generate-docs` was never in the per-app command set, so this had been the behaviour since the command was introduced — not a regression.)

In a workspace, `/aaid-generate-docs` now asks **first** (Step 0) whether you're documenting the **overall / project-level** system or a **specific service**, and lists every configured service. The chosen scope fixes two roots for every output path:

- **`{root}`** — the scope's top directory, where `README.md`, `CHANGELOG.md`, and `CONTRIBUTING.md` live (workspace root for *overall*, the service's own folder for a service).
- **`{base}`** — the scope's `aaid_artifacts/`, where the API reference, project overview, and component deep-dives are written (and read from, for the overview's architecture/requirements inputs).

So the backend's API reference lands in `./backend/aaid_artifacts/docs/api-reference.md` and its README in `./backend/README.md`, while an overall README/overview stays at the workspace root. Service docs stay inside their service; the command never writes a service's docs to the root or vice-versa.

This change is scoped to `/aaid-generate-docs` only — no other command's behaviour was touched. Single-app projects are unchanged (no Step 0; identical literal paths as before). **Regenerate commands after upgrading** — run `aaid init`, then reload your editor window.

> Note: the CLI twin `aaid run docs` (and its `DocsAgent`) still writes to root-relative paths and `aaid run` has no `--app` flag — that surface remains a separate, unaddressed gap.

---

## [1.8.0] — 2026-07-10

### Fixed — `/aaid-publish` is now workspace-aware

Previously `/aaid-publish` always discovered from and wrote to the workspace-root `aaid_artifacts/`, even in a workspace — so a service's own docs couldn't be published into that service, and the command couldn't distinguish an overall doc from a service doc. (`/aaid-publish` was never in the per-app command set, so this had been the behaviour since the command was introduced in 0.3.0 — not a regression.)

In a workspace, `/aaid-publish` now asks **first** whether you're publishing an **overall / project-level** doc or a **service-specific** one, and lists every configured service. The chosen scope fixes the base directory for both discovery and output:

- **Overall** → workspace root `aaid_artifacts/` — product-wide docs are discovered and written to `aaid_artifacts/exports/` there.
- **A service** → that service's `<path>/aaid_artifacts/` — service docs are discovered and written to the service's own `exports/` (falling back to the workspace-root template if the service has none).

Single-app projects are unchanged. **Regenerate commands after upgrading** — run `aaid init`, then reload your editor window.

---

## [1.7.0] — 2026-07-10

### Added — multi-service context packs (`aaid context export` in workspaces)

`aaid context export` now understands workspaces. Previously it bundled only the workspace-root artifacts and silently ignored each service's own `aaid_artifacts/` — so a BA pack for a multi-service product missed the service-specific requirements and domain rules. It now assembles the shared **product** context *plus* every selected service, and it does so as a curation choice you control.

- **Shared + per-service, always labelled.** The pack always includes product-level context, then layers each service's artifacts as labelled sections (`## <service> — Requirements`, `## <service> — Domain glossary & business rules`, …) so a story assistant never conflates one service's domain language with another's. A `Services included:` line records provenance.
- **Interactive app checklist.** Run it in a workspace and you get a checkbox of every configured app — all pre-selected, unselect any to skip. Apps with no `aaid_artifacts/` are annotated and pre-unchecked; a missing path is flagged in red.
- **Scriptable overrides (CI-safe).** `--all-apps` (everything, no prompt), `--app <name>` (repeatable / comma-separated subset), `--yes` (accept all). A **non-TTY shell defaults to all apps** instead of hanging, so `aaid context export --all-apps` drops cleanly into a CI job on merge.
- **Per-service files.** Selecting exactly one service writes a service-suffixed pack (`context-pack-ba-<service>.md`) and instructions, so per-service Claude Projects don't overwrite each other.
- **Loud on misconfiguration.** An `apps[].path` that doesn't resolve now warns explicitly (`check aaid.config.yaml apps[].path`) and is skipped, rather than a whole service silently vanishing from the pack.
- **Service-aware instructions.** For multi-service packs, `story-assistant-instructions.md` gains a "Multiple services" section telling the assistant to determine (or ask) which service a story targets and to ground it in that service's section plus shared product rules.

Single-app projects are unchanged.

---

## [1.6.0] — 2026-07-08

### Added — `aaid context export` (portable context packs for non-repo roles)

Bundles the project's durable context into a single self-contained file so people who don't work in the repo — Business Analysts especially — can still work *with* the app's context. It's a projection of existing artifacts (no new source of truth), so it needs **no API key** and is safe to run in CI.

- **`aaid context export --audience ba|dev|all`** (default `ba`) → writes `aaid_artifacts/exports/context-pack-<audience>.md`.
  - **`ba`** — requirements / PRD / BRD + **domain glossary** (the Domain section of `.aaid/memory.md`) + backlog + story conventions. Deep architecture, ADRs, full memory, and the codebase map are trimmed.
  - **`dev`** — architecture + arch-views + ADRs + conventions (`project-context.md`) + full memory + codebase map, for onboarding.
  - **`all`** — the union.
- BA/all exports also emit **`story-assistant-instructions.md`** — a ready-to-paste instruction block that turns a shared Claude Project into an app-aware story-writing assistant.
- Reports which artifacts were included vs missing (with fixes), and strips YAML frontmatter from bundled sections.

**BA workflow it unlocks:** run `aaid context export`, upload the pack as *knowledge* to a shared Claude Project, paste `story-assistant-instructions.md` as the Project's *instructions* — BAs then draft app-aware, tracker-ready stories from the browser (no repo, no IDE). Re-run on design changes, or wire into CI on merge to keep it fresh.

---

## [1.5.0] — 2026-07-08

### Added — QA test automation (`aaid qa-automation` + `/aaid-automate`)

A Playwright-based automation layer driven by story test plans — the acceptance criteria the team already agreed on become the source of truth for what gets automated.

**New CLI namespace `aaid qa-automation`** (alias: `aaid qa`):
- **`setup`** — readiness check (aaid init'd, architecture, test plans, git, app reachable) → scaffolds a `qa-automation/` suite (Playwright config with `e2e` + `api` projects, smoke spec, page-object + fixture skeletons, conventions README), registers it as a workspace app so gates and the pre-commit hook cover test code, writes a `qa-e2e` CI workflow (smoke on PR, full on main), and wires **Playwright MCP** into `.mcp.json` so chat agents can drive a real browser. `--check`, `--dir`, `--skip-install`, `-y`.
- **`status`** — per-story dashboard: test cases ⇄ automated specs ⇄ last-run results ⇄ **acceptance-criteria coverage**, with gaps flagged (unautomated P1 cases, ACs with no covering test). Derived entirely by scanning test plans, spec tags, and the last Playwright report — no stored state to drift. `--story` for detail, `--json`.
- **`run`** — scoped runs by aaidlc concepts: `--story STORY-014` (tag-grep), `--smoke`, `--project e2e|api`.

**New chat commands:**
- **`/aaid-automate [story]`** — turns a test plan's E2E cases into tagged Playwright specs: explores the live app via Playwright MCP (role-based locators), places files by the **folders = features, tags = stories** convention, reuses page objects, runs and iterates (fix-after-approval, never weakens assertions), and writes traceability back into the test plan's "Automation status" section.
- **`/aaid-qa-status`** — the dashboard in chat, with next actions offered for gaps and failures.

**The traceability chain:** AC (story) → TC (`test-plan.md`) → spec (`@TC-n` tag) → last-run result. `aaid test-plan` output now ends with an "Automation status" section that `/aaid-automate` maintains. Test plans, `/aaid-dev-story` next-steps, and `/aaid-tutorial` all surface the automation step after implementation.

---

## [1.4.0] — 2026-07-07

### Added — `aaid test-plan` / `/aaid-test-plan` (QA test plans)

Generates an **acceptance-criteria-traceable test plan** for a story: manual test cases (Given/When/Then, typed and prioritized), a **traceability table** mapping every AC to its covering case (flagging any AC with no test), and automation notes — written to `implementation/<STORY-ID>/test-plan.md`.

- Serves **manual QA** (executable cases they can read in a browser Claude Project via the context pack) and **automation QA / SDETs** (hand the plan to `/aaid-generate-tests` to codify).
- Available as `aaid test-plan <STORY-ID>` (CLI) and `/aaid-test-plan` (chat).
- Recommended after implementation — now surfaced in the `/aaid-dev-story` next-steps and the `/aaid-tutorial` build loop.

---

## [1.3.0] — 2026-07-07

### Added — `aaid sync` (reconcile projections after chat-driven changes)

`sprint-status.yaml`, `.aaid/context.md`, and the per-story `implementation/<STORY-ID>/story.md` files are **projections** of `.aaid/state.json`. CLI commands (`sprint`, `story`, `gate`, `epic`) refresh them automatically; **chat commands edit `state.json` directly and did not**, so after chat-driven sprint planning or story updates the projections went stale (e.g. `sprint-status.yaml` never populated).

- **`aaid sync`** regenerates all projections from `state.json` with **no state change** — the fix when `sprint-status.yaml` looks stale or empty.
- The chat state-mutating commands (`/aaid-sprint-plan`, `/aaid-story-update`, `/aaid-backlog-groom`) now instruct the agent to **run `aaid sync`** after editing `state.json`, so chat-driven changes keep the projections current — matching the CLI path.
- `/aaid-tutorial` now explains the state-vs-projections model and when to run `aaid sync`.

---

## [1.2.0] — 2026-07-07

### Changed — pre-commit hook runs every gate (no short-circuit)

The generated pre-commit hook chained gates with `&&`, so if `code-standards` failed (a lint error, or a missing linter like phpcs), `security-scan` **never ran** — its findings, including hardcoded secrets, stayed hidden until the earlier gate happened to pass. Security checks should never be gated behind code quality.

The hook now runs **all** gates, surfaces every failure in a single commit attempt, and blocks the commit if **any** gate fails — via an accumulated exit code (`|| FAILED=1` … `exit "$FAILED"`), not a bare `;` (which would have masked an earlier gate's failure whenever a later gate passed). Applies to single-repo, monorepo, and polyrepo hooks.

**Regenerate existing hooks after upgrading** — run `aaid init --hook-only`.

---

## [1.1.0] — 2026-07-07

### Fixed — polyrepo pre-commit hook ran the gate outside the git repo

In a polyrepo workspace (each service has its own `.git`), the generated per-service pre-commit hook `cd`-ed up to the workspace root to locate `aaid.config.yaml`. But in a polyrepo the workspace root isn't a git repo, so every `git diff --cached` call failed and `code-standards` / `security-scan` passed on an empty set — hardcoded secrets and other issues slipped through on commit, even though the same gate caught them when run directly from the service.

The generated hook now runs from the service's own repo root (`cd "$(git rev-parse --show-toplevel)"`) and discovers `aaid.config.yaml` by searching upward. Single-repo and monorepo hooks were unaffected.

**Existing polyrepo projects must regenerate their hooks after upgrading** — run `aaid init --hook-only` (ensure app paths in `aaid.config.yaml` are correct), or update the `cd` line in each service's `.git/hooks/pre-commit` by hand.

---

## [1.0.0] — 2026-07-07

First stable release. Consolidates the 0.7.x line into a 1.0 milestone: enforced quality gates, adversarial review (advisory or blocking), persistent context and cross-session memory, versioned co-located artifacts, guided onboarding, and a test suite.

### Fixed — pre-commit gates could silently pass without scanning staged files

Two path-resolution bugs in `getStagedFiles()` caused `code-standards` and `security-scan` to run on an **empty file set and pass green without scanning anything** (fail-open — hardcoded secrets and other issues slipped through):

1. **Subdirectory / nested layout** — staged paths from `git diff --cached --name-only` are relative to the **repo root**, but were resolved against the current directory. Committing from any subdirectory made every path resolve wrong and get dropped. Now resolved against `git rev-parse --show-toplevel`.
2. **Polyrepo workspace `--app` scoping** — when a service has its own `.git`, the repo root already *is* the app directory, but the `--app` filter re-applied the app path (scoping to `app/app/`) and filtered everything out. The filter now detects when the repo root is the app's own repo and skips the redundant scoping; monorepo scoping is unchanged.

Added regression tests for the subdirectory, polyrepo, and monorepo cases.

### Refreshed default publish template

The default HTML template (`aaid_artifacts/templates/default.html`, used by `/aaid-publish`) has a new editorial design — engineering title-block cover, numbered section headings, refined typography and print styles. Adds an `{{owner_name}}` placeholder (filled during publish). Freshly initialized projects get the new template; existing projects keep their current one unless you delete `aaid_artifacts/templates/default.html` and re-init.

### Multi-lens adversarial review

`aaid review` / `/aaid-review` now run as a **panel of independent reviewers** rather than a single pass — artifact reviews convene a Skeptic (consistency), Builder (completeness/feasibility), Breaker (ambiguity/edge cases) and Tester (testability); code reviews run Correctness, Security and Maintainability lenses — then synthesize deduplicated, severity-tagged findings (taking the higher severity on disagreement).

### Blocking-review gate (opt-in)

The adversarial review can now **enforce**, not just advise. A new optional gate reads each artifact's `review.md` verdict and blocks phase progression when it fails:

```yaml
gates:
  adversarial_review: { enabled: true, blocking: false, block_on: [critical] }
```

- **Advisory by default** (`blocking: false`) — reviews still just write `review.md`.
- With `blocking: true`, `aaid sprint plan` halts if a planning artifact's review has a `NOT_READY`/`CHANGES_REQUESTED` verdict or a finding at a `block_on` severity — until fixed or overridden with `aaid gate skip adversarial-review -r "reason"` (audit-trailed).
- Severity-gated (defaults to `critical` only), because a semantic LLM verdict shouldn't hard-block on low-confidence findings.

### `/aaid-tutorial`

A guided, step-by-step onboarding command. It asks whether you're on a **new** or **existing (brownfield)** project, then walks through exactly which commands to run, **where** (chat vs terminal), and **why** — from `init` through the build loop. Listed at the top of `/aaid-help`.

### Clearer guided next steps

Every suggested next step now states **where** to run it. Chat suggestions lead with the `/aaid-…` command and mark CLI-only actions "(CLI, in terminal)"; CLI hints lead with the `aaid …` form and pair the chat alternative.

- **Fixed a broken suggestion** — `aaid sprint create` (which doesn't exist) is now `aaid sprint plan` / `/aaid-sprint-plan` everywhere it was referenced.
- **Brownfield onboarding order** — after `aaid migrate` / `/aaid-migrate`, the guidance now leads with **`aaid index`** to prime codebase context and cut token usage, then quality gates, then sprint planning — instead of jumping straight to a sprint.
- Every planning/dev/review "What's next" section was swept to lead with the chat command and label CLI-only steps.

### Tests

Added a Jest (ts-jest) test suite — the project previously had none. Initial coverage: the memory writer, the blocking-review gate, and the v0.7 per-story artifact layout (14 tests). Run with `npm test`.

---

## [0.7.1] — 2026-06-30

### Live context via a file-ownership split (`@`-import)

aaid keeps live project context (active sprint, in-flight stories, gate results) in the framework-owned **`.aaid/context.md`**, and your **`CLAUDE.md`** pulls it in with a single `@.aaid/context.md` import line. Two clean ownership zones: aaid owns the context file and rewrites it on every state change; you own `CLAUDE.md` and aaid never modifies your content. Claude Code loads fresh context every session with no re-analysis.

- `.aaid/context.md` is shareable (only `.aaid/state.json` is gitignored) and regenerates from state, so it's safe on a fresh clone.
- `@`-import is a Claude Code convention; other agents (e.g. Copilot) can reference `.aaid/context.md` directly — the file exists for them regardless.
- `aaid status` (or any state-mutating command) keeps `.aaid/context.md` current and ensures the import lines are present in `CLAUDE.md`.

### Cross-session memory (`.aaid/memory.md`)

Agents and developers can now record durable knowledge that persists across sessions — the experiential complement to `state.json` (which holds current state). `.aaid/memory.md` is an agent-written log with sections for **Decisions**, **Gotchas & Bugs**, **Patterns & Conventions**, **Domain**, and **Notes**.

- aaid seeds the file once and **never overwrites it** — entries are only appended.
- It is imported into every Claude Code session via `@.aaid/memory.md` (added alongside the context import), so a lesson learned today is available automatically next time.
- **`aaid remember "<note>" -t <decision|gotcha|pattern|domain|note>`** appends a dated entry to the right section; **`aaid memory`** prints the file.
- **`/aaid-remember`** is the chat equivalent — it classifies the note and appends it.

### Adversarial review — `aaid review` / `/aaid-review`

A unified review command that fills the `review.md` slot the artifact layout reserves. It dispatches on its target:

- **A planning artifact** (`prd` · `brd` · `architecture` · `backlog` · `srs` · `gtm` · `requirements`) → an adversarial pass for consistency, completeness, ambiguity, feasibility, and testability, with **severity-tagged findings** (CRITICAL / HIGH / MEDIUM / LOW) and a verdict (READY / READY_WITH_FIXES / NOT_READY), written to `planning/<target>/review.md`.
- **Code** (a file, directory, or STORY-ID) → a PR-style code review (BLOCKER / MAJOR / MINOR / NIT + verdict), written to the story's `review.md` or `reviews/<date>-code-review.md`.
- **No target** → it asks what to review and dispatches on your answer.

Available as the `aaid review <target>` CLI and the `/aaid-review` chat command. The dedicated `/aaid-review-code` remains for code-only review. Review is recommended (not forced) at the natural points — after architecture, PRD, and backlog generation — via the "What's next" suggestions on both surfaces.

---

## [0.7.0] — 2026-06-30

### Co-located, versioned artifact layout

`aaid_artifacts/` is organised as co-located deliverable folders with built-in version history. `.aaid/state.json` is the machine source of truth; the artifact tree is its human-readable projection.

```
aaid_artifacts/
├── project-context.md              # static rules spine (stack, patterns, conventions)
├── sprint-status.yaml
├── planning/
│   ├── prd/{ prd.md, review.md, versions/vNNN-YYYY-MM-DD/ }
│   ├── brd/ · requirements/ · backlog/ · gtm/ · …   (folder per deliverable)
│   └── architecture/
│       ├── architecture.md
│       ├── arch-views.md           # System Map / Module Map / Data Flow /
│       │                           #   Dependency Graph (Mermaid)
│       ├── archdeck.html           # optional presentable slide deck
│       ├── adrs/
│       └── components/
├── implementation/
│   └── {STORY-ID}/{ story.md, impl-notes.md, review.md, versions/ }
├── sprints/{SPRINT-ID}/{ summary.md, retrospective.md }
├── standups/YYYY-MM-DD.md
├── reviews/YYYY-MM-DD-{hint}.md     # /aaid-review-code, /aaid-debug logs
├── logs/{ daily-*.md, changelog.md, deferred.md }
├── docs/ · templates/ · exports/
```

- **Co-located deliverables** — each planning artifact and each story lives in its own folder alongside its `review.md` and version history. Portable, reviewable as a unit.
- **Git-free versioning** — regenerating an artifact snapshots the prior copy into `versions/vNNN-YYYY-MM-DD/` before overwriting. The current file always stays at the known root path (`planning/prd/prd.md`), so "where is the current X" is never ambiguous — and history is preserved without relying on git.
- **Per-story folders** — `implementation/{STORY-ID}/` holds `story.md` (live record), `impl-notes.md` (dev agent output), and `review.md`.
- **Architecture deliverable** — `architecture.md` + `arch-views.md` (the four AAID diagram views) + optional `archdeck.html`; ADRs under `planning/architecture/adrs/`.
- **Workspace mode** — product-wide planning lives at the workspace root; app-specific architecture, implementation, and docs live inside each app directory. The same layout applies at both levels.

### Added

- **`aaid restructure`** — syncs a project's `aaid_artifacts/` layout with the installed aaidlc version. Run it after upgrading aaidlc to pick up any layout refinements; on an already-current project it is a no-op. Non-destructive; supports `--dry-run`.

---

## [0.6.13] — 2026-06-27

### Changed

- **CLI workflow hints now suggest both CLI and chat commands** for planning phase transitions

  Previously, hints shown after `aaid run pm --task *` and `aaid run architect` only referenced CLI commands. All planning hints now include the equivalent `/aaid-*` chat command with a `Claude Code / Copilot` note, so users know they can continue in chat or in the terminal interchangeably:
  - `pm-requirements` → adds `/aaid-brd` chat option
  - `pm-brd` → adds `/aaid-prd` chat option
  - `pm-prd` → adds `/aaid-backlog` chat option
  - `pm-backlog` → adds `/aaid-architecture` chat option
  - `pm-gtm` → adds `/aaid-backlog` chat option
  - `pm-project-plan` → adds `/aaid-requirements` chat option
  - `architect` → adds `/aaid-sprint-board` chat option
  - `sprint-plan` → adds `/aaid-sprint-board` chat option
  - `story-done-more` → adds `/aaid-dev-story` chat option for implementing next story in chat

- **`aaid init` no longer creates `aaid_artifacts/tracking/stories/`**

  The `tracking/stories/` folder was created on init but never written to by any CLI command (runtime code writes dated snapshots to `implementation/{date}/stories/` and live files to `implementation-artifacts/`). Removed from `ensureStructure()` to avoid confusing empty folders. `implementation-artifacts/` is now explicitly created on init instead, since it is the canonical per-story artifact location.

- **`/aaid-write-story` save path corrected**

  The chat command template previously instructed the AI to save written stories to `aaid_artifacts/tracking/stories/[STORY-ID].md`. Updated to `aaid_artifacts/implementation-artifacts/[STORY-ID]-[slug].md` so AI-written stories land in the same location that `status-writer.ts` auto-maintains, keeping all per-story files in one place.

---

## [0.6.12] — 2026-06-26

### Added

- **Workflow guidance — "What's next" hints** at every phase transition

  AAIDLC now actively guides users to the next step after each command, matching the conversational suggestion style popularised by BMAD.

  **CLI hint boxes** — printed to stdout after every state-mutating command:
  - `aaid run pm --task <X>` → suggests next PM task or architect
  - `aaid run architect` → suggests `aaid sprint plan`
  - `aaid run qa` → suggests security agent
  - `aaid run security` → suggests `aaid story done`
  - `aaid run devops` → suggests sprint close
  - `aaid run dev --story` → suggests gates + test generation
  - `aaid sprint plan` → suggests `aaid story start`
  - `aaid sprint complete` → suggests next sprint plan
  - `aaid story start` → suggests dev agent
  - `aaid story done` → smart: suggests next story (if sprint still has backlog) or `aaid sprint complete` (if all done)
  - `aaid story block` → suggests standup + defer options
  - `aaid gate run all` → suggests QA agent (non-staged mode only)

  All hints rendered as a formatted box with `→ Label   command — note` rows via `printWorkflowHint()` in `src/core/next-steps.ts`.

  **Chat command "What's next" sections** — conversational guidance appended to 8 slash command templates in `src/core/command-generator.ts`:
  - `/aaid-requirements` → suggests BRD / PRD / backlog
  - `/aaid-prd` → suggests backlog
  - `/aaid-backlog` → suggests architect
  - `/aaid-architecture` → suggests `aaid sprint plan`
  - `/aaid-dev-story` → suggests test generation + gates
  - `/aaid-generate-tests` → suggests coverage gate + code review
  - `/aaid-review-code` → conditional: APPROVED → `aaid story done`; CHANGES_REQUESTED → fix and re-review
  - `/aaid-sprint-plan` (Step 5) → updated to conversational tone; fixed `/aaid-standup` → `/aaid-status`

---

## [0.6.11] — 2026-06-26

### Added

- **Auto-generated `aaid_artifacts/sprint-status.yaml`** — human-readable YAML tracking file maintained automatically alongside `.aaid/state.json`

  Inspired by BMAD method's `sprint-status.yaml`. Written on every state mutation (story start/done/block, sprint plan/complete) via `writeLiveContext`.

  Structure:
  - Comments header with STATUS DEFINITIONS and CLI command reference for each transition
  - Document metadata: `generated`, `last_updated` with narrative note (e.g. `3/12 stories done, 2 in-progress`), `project`, `active_sprint`, `story_location`
  - `development_status:` block organised by epic, each epic labelled with its title
  - Epic status **derived from stories** (not from stored `epic.status`): `done` when all stories done, `in-progress` when any active, `backlog` otherwise
  - Story entries as `STORY-ID-slug: status` — one line per story, git-diff friendly
  - Inline comments for story points and blocked reason

  Example:
  ```yaml
  EPIC-01: in-progress
  STORY-001-user-auth-api: done         # 5 pts
  STORY-002-user-profile-completion: in-progress  # 3 pts
  STORY-003-session-management: blocked  # BLOCKED: waiting on Redis provisioning
  ```

- **Auto-generated per-story markdown files** at `aaid_artifacts/implementation-artifacts/{STORY-ID}-{slug}.md`

  One file per story, updated on every state change. Structure mirrors BMAD's individual story files:
  - YAML frontmatter: `story_id`, `epic_id`, `sprint`, `status`, `story_points`, `completed_at` / `updated_at`
  - Metadata table: epic, sprint, status, story points
  - User story in full (as a / I want / so that)
  - Acceptance criteria with checkboxes — auto-checked when story status is `done`
  - Blocker section (shown only when `status: blocked`)
  - Deferred section (shown only when `status: deferred`)
  - Dates: created, last updated, completed

  Both files are generated by the new `src/core/status-writer.ts` module via `syncImplementationArtifacts()`, hooked into `writeLiveContext` so they stay current without any extra commands.

---

## [0.6.10] — 2026-06-26

### Added

- **`aaid standup` — daily standup CLI command**

  Produces a structured Yesterday / Today / Blockers standup report for the active sprint, directly from `.aaid/state.json`.

  - **Fast mode (default)**: reads sprint state, categorises stories (done last 48h, in-progress, in-review, blocked), renders coloured standup report, shows sprint health with AT RISK flag when < 60% complete with < 5 days remaining
  - **`--full` flag**: AI-orchestrated standup — invokes four agent roles (Dev, QA, Security, Architect) sequentially using the orchestrator pattern; each agent receives the cumulative context of all prior agents' updates, enabling genuine cross-agent awareness in a single standup run
  - **`--save` flag**: persists the report to `aaid_artifacts/standups/YYYY-MM-DD.md` (ANSI codes stripped)
  - Graceful no-sprint handling: warns and exits cleanly when no sprint is active

- **`/aaid-daily-standup` chat command**

  New slash command for Claude Code and GitHub Copilot that runs a full AI standup orchestration in the chat window:
  - Reads `.aaid/state.json` for current sprint state
  - Speaks from Dev, QA, Security, and Architect roles in sequence — each role informed by what prior agents said
  - Outputs sprint health summary with AT RISK detection
  - Offers conversational story-status updates at the end (applied directly to `state.json`)

### Changed

- **`/aaid-standup` chat command renamed to `/aaid-status`** — the existing sprint-state reader is now `/aaid-status` which better reflects its purpose (quick project health check). The `/aaid-daily-standup` command is the new full standup experience.
- `aaid --version` now reports `0.6.10`

---

## [0.6.9] — 2026-06-24

### Added

- **Full .NET / C# stack support**

  C# was already a recognised language; this release makes it a first-class citizen with feature parity to TypeScript, Python, Java, and Go.

  **`aaid init` — 8 .NET framework choices** (was 2):
  - ASP.NET Core (MVC / Web API)
  - Minimal API
  - Blazor Server
  - Blazor WebAssembly
  - gRPC Service
  - MAUI (Mobile / Desktop)
  - WPF
  - Console / Class Library

  **Code-standards gate** — new for .NET:
  - EF Core N+1 query detection inside loops (`FindAsync`, `ToListAsync`, `FirstOrDefaultAsync`, etc.)
  - Source-root fallback: scans the project root (skipping `bin/`, `obj/`, `TestResults/`) when no `src/` directory exists, which is normal for .NET project layouts

  **Test-coverage gate** — new for .NET:
  - Reads Cobertura XML from `TestResults/**/coverage.cobertura.xml` (produced by `dotnet test --collect:"XPlat Code Coverage"`)
  - Remediation message updated to `dotnet test` + coverlet instructions

  **Security-scan gate** — new for .NET:
  - Dependency audit via `dotnet list package --vulnerable` (built into .NET 5+ SDK, no extra install)
  - ASP.NET Core security-header detection: checks for `UseHsts`, `UseHttpsRedirection`, `AddHsts`, `NWebsec` in `Program.cs` / `Startup.cs`
  - Scans `Program.cs` and `Startup.cs` as entry-point files in the header check

---

## [0.6.8] — 2026-06-24

### Added

- **`aaid index` — codebase symbol index + dependency graph**

  Builds a structural map of your codebase so CLI agents receive precise project context instead of starting from zero on every run. No new dependencies — uses pure regex extraction, zero native modules required.

  **Level 1 — Symbol index** (`.aaid/codeindex.json` + `.aaid/repomap.md`):
  Walks the source tree for all 8 supported languages, extracts per-file exports (classes, functions, interfaces, types, enums), and generates a compact repomap. The repomap groups files by directory and lists each file's exported symbols and its dependencies in ~3 lines per file — typically 2,000–4,000 tokens for a mid-size codebase.

  **Level 2 — Dependency graph** (stored inside `codeindex.json`):
  Resolves local imports (`./`, `../`) to actual file paths, building a forward dependency map (`file → files it imports`) and a reverse map (`file → files that import it`). Used by reviewer and security agents to understand impact radius of changes.

  **CLI:**
  ```
  aaid index           # full build on first run, incremental thereafter
  aaid index --full    # force full rebuild
  aaid index --status  # show age, file count, and staleness without rebuilding
  ```

  **Incremental updates**: only re-parses files whose `mtime` changed since the last build — typically runs in milliseconds on established projects.

  **Agent integration**: all CLI agents (`dev`, `qa`, `security`, `reviewer`, `architect`, `docs`, `devops`) automatically include the repomap in their system prompt when `.aaid/repomap.md` exists. If the index is stale (files modified since last build or older than 24 hours), a warning is inlined in the repomap header — the agent run is never blocked.

  **Token impact**: agents that previously received no codebase context now get a ~3,000-token structural overview instead of asking questions to discover file locations. Agents that previously read 5–10 full files to understand structure can now target only the relevant ones — typical input token reduction of 50–70% on established projects.

  Supports all 8 languages: TypeScript, JavaScript, Python, Java, PHP, Go, Ruby, Rust, C#.

---

## [0.6.7] — 2026-06-23

### Added

- **`aaid init --copilot`** — generates GitHub Copilot Chat prompt files for an already-initialised project. Running the command produces:
  - **`.github/prompts/aaid-*.prompt.md`** — all 30 aaidlc prompts in Copilot's reusable-prompt format. Type `#aaid-requirements`, `#aaid-dev-story`, etc. in Copilot Chat to invoke them, the same way Claude Code users type `/aaid-requirements`.
  - **`.github/copilot-instructions.md`** — workspace-level Copilot instructions containing project name, stack, patterns, the full prompt list, and guidance on which files to include as context (`#file:.aaid/state.json`, `#file:aaid_artifacts/planning/requirements.md`, etc.).

  File-save instructions inside each prompt are adapted for Copilot's constraints: instead of "write to disk using your file tools" (which Claude Code executes automatically), they read "copy the output and save it manually to `<path>`". Content generation quality is identical; the difference is that Copilot users copy output to disk rather than having it written automatically.

  **Coverage vs Claude Code**: planning interviews, code generation, architecture, reviews, and DevOps commands work fully. State-mutating commands (`/aaid-sprint-plan`, `/aaid-story-update`) display correctly but require the `aaid` CLI for the write-back step.

  Workspace mode is respected — per-app prompts include the workspace service selector preamble.

  Re-run `aaid init --copilot` any time to regenerate (e.g. after adding a new service with `--add-service`).

---

## [0.6.6] — 2026-06-23

### Fixed

- **Pre-commit hook: polyrepo workspace support** — workspaces where each service has its own `.git` repository (polyrepo) now get a pre-commit hook installed correctly. Previously `aaid init` checked only for `.git` at the workspace root; in a polyrepo that directory doesn't exist, so hook installation was silently skipped with "not a git repo?". Now `aaid init` detects the polyrepo pattern and installs a targeted hook inside each service's `.git/hooks/` directory. Each per-service hook navigates to the workspace root (via a relative path) before running `aaid gate run ... --app <name>`, so `aaid.config.yaml` is always found. The success message shows "Pre-commit hook installed in N service repos (polyrepo workspace)" confirming how many services received the hook.

---

## [0.6.5] — 2026-06-23

### Fixed

- **Pre-commit hook not installed when `.git/hooks/` directory is missing** — `aaid init` silently skipped hook installation if the `.git/hooks/` subdirectory did not exist (common in freshly cloned repos or repos initialised outside Git clients). The check now validates that `.git/` exists (confirming it is a git repo), then creates `.git/hooks/` automatically before writing the hook.

---

## [0.6.4] — 2026-06-22

### Fixed

- **Pre-commit hook PATH broken on Windows** — the hook used `npm config get prefix` to locate the `aaid` binary, but on Windows this returns a backslash path (`C:\Users\...\npm`) that Git Bash (sh) cannot resolve. `aaid` was never found, causing the hook to silently fall back to `npx` (slow) or skip gates entirely. Fixed by detecting Git Bash via `cygpath` and converting the Windows path to a POSIX path before appending `/bin` to `$PATH`. The hook now reliably finds the globally-installed `aaid` binary on Windows.

  To apply the fix to an existing project: run `aaid init --hook-only` to reinstall the hook.

---

## [0.6.3] — 2026-06-22

### Added

- **`/aaid-sprint-plan` slash command** — interactive sprint planning entirely from VS Code chat. Previously the only way to plan a sprint was `aaid sprint plan` from the terminal. The new command reads state.json, displays the full backlog grouped by epic, asks for sprint goal and duration, lets you select stories by number or ID, shows a confirmation summary with total points, then writes the sprint directly to state.json and sets `currentSprintId`. Users who work entirely inside Claude Code no longer need to drop to the terminal to plan a sprint.

- **`/aaid-backlog-groom` epic management (Step 4)** — backlog grooming sessions now include an epic management step. After the grooming output is produced, the command asks if you want to create new epics, assigns the next available `EPIC-00N` ID, writes them to `tracking.epics[]` in state.json, optionally assigns new stories to those epics, and marks any fully-completed epics as done. Previously epic creation was only possible via `aaid epic add` in the terminal.

### Fixed

- **`aaid init --add-service` now fully self-contained** — previously it updated `aaid.config.yaml` and then told you to run `aaid init` again to complete setup. It now does all three steps itself:
  1. Adds the new app to `aaid.config.yaml`
  2. Creates `aaid_artifacts/` directory structure inside the new app's path
  3. Regenerates all `.claude/commands/` slash commands for the full updated workspace (with the new app included in the workspace preamble)

  No second `aaid init` needed. The new service is fully wired up in one command.

### Changed

- Total slash commands: **29 → 30**.
- Recommended greenfield flow in README updated to include `/aaid-sprint-plan` after `/aaid-backlog`.

---

## [0.6.2] — 2026-06-22

### Changed

- **`/aaid-requirements` incremental mode** — the command now checks for an existing `aaid_artifacts/planning/requirements.md` before starting the interview. If the file exists, it reads it silently and asks only "What is the new feature or change in scope?" — then appends new epics, stories, NFRs, and open questions under a dated `## Feature Addition — [name] — [date]` heading. The full 8-question interview only runs when the file does not exist. Running `/aaid-requirements` on an established project no longer risks overwriting prior requirements.

- **`/aaid-architecture` incremental mode** — same pattern for `aaid_artifacts/planning/architecture.md`. On an existing file, asks what changed and appends only the affected sections (new ADRs, new components, new API endpoints, updated data model) under a dated `## Architecture Update — [name] — [date]` heading. Full generation only on first run.

---

## [0.6.1] — 2026-06-22

### Fixed

- **`aaid init` workspace artifact gap** — in workspace mode, `aaid init` now creates `aaid_artifacts/` directory structure inside every app directory (not just the workspace root). Previously per-app `aaid_artifacts/` directories were only created lazily when implementation commands first ran, causing `aaid status` and gate checks to report missing artifact directories on freshly-initialised workspace apps.

- **`/aaid-scaffold` per-app save path in workspace mode** — the scaffold summary now saves to `{selected-app-path}/aaid_artifacts/planning/scaffold.md` instead of the workspace-root `aaid_artifacts/planning/scaffold.md`. Previously running `/aaid-scaffold` on a second app would silently overwrite the first app's scaffold.md.

- **`/aaid-pattern-audit` per-app save path in workspace mode** — same fix: audit report saves to `{selected-app-path}/aaid_artifacts/planning/pattern-audit.md`. Multiple apps each retain their own audit independent of each other.

- **`workspaceAppSelector` preamble** — the workspace preamble prepended to per-app commands now explicitly states the per-app planning artifact path (`{selected-app-path}/aaid_artifacts/planning/`) alongside the existing implementation path guidance.

---

## [0.6.0] — 2026-06-21

### Added

#### Live context — zero re-analysis on session restart

- **`writeLiveContext` / CLAUDE.md auto-injection** — aaidlc now maintains a live context block inside your project's `CLAUDE.md`, delimited by `<!-- aaid-context-start -->` / `<!-- aaid-context-end -->` markers. The block is automatically written (or updated in-place) every time a state-mutating CLI command completes: `aaid sprint plan|complete|defer`, `aaid story start|review|done|block|add`, `aaid epic add|update`, `aaid gate run|skip`, and `aaid init`. Claude Code loads `CLAUDE.md` at every session start, so after restarting VS Code you have instant access to:
  - Active sprint ID, goal, day N of M, story progress %
  - In-progress, in-review, and blocked stories with reasons
  - Per-epic progress bars and story counts
  - Active gate bypasses with expiry dates and reasons
  - Which planning artifacts are present on disk

  No manual context re-establishment, no re-analysis, no 20-minute morning warm-up. The context block is best-effort — it never blocks or fails a CLI operation if CLAUDE.md is read-only or missing.

#### Quality gate — syntax checking for all 8 supported languages

Every language now has at least one **always-available** syntax check using a tool that ships with the language runtime, independent of any external linter install:

- **PHP** — `php -l` runs on every staged `.php` file before phpcs. `phpcs` is a style checker and does not catch syntax errors; `php -l` does.
- **Python** — `python -m py_compile` runs on staged `.py` files as a fallback layer alongside ruff.
- **Java** — `javac` runs per staged `.java` file (parse/syntax errors only; classpath-resolution errors are filtered out). Also scans `src/` on full gate runs. Previously Java staged lint was skipped entirely.
- **Ruby** — `ruby -c` runs on every staged `.rb` file, equivalent to PHP's `php -l`.
- **Go** — `go vet` runs on the package directories of staged `.go` files; `go vet ./...` on full scans.
- **Rust** — `cargo check` runs before `cargo clippy` as an always-available compile check.
- **C#** — `dotnet build --no-restore -q` is now registered as both the linter and the syntax check for C# projects. C# previously had no linter configured — all C# files passed the lint check unconditionally.

### Fixed

- **`parseLintErrorCount` silent-pass bug** — the fallthrough case returned `0` for all unhandled languages. This caused a missing/failing linter to report "0 lint errors" and pass silently instead of surfacing a gate failure. Now returns `null`, which correctly blocks with "linter not installed or failed to run".
- **`parseLintErrorCount` for PHP** — phpcs JSON (`{totals: {errors: N}}`) is now parsed correctly.
- **`parseLintErrorCount` for Go** — golangci-lint JSON (`{Issues: [...] | null}`) is now parsed correctly; violation counts display accurately instead of "linter not installed".
- **`parseLintErrorCount` for Ruby** — rubocop JSON (`{summary: {offense_count: N}}`) is now parsed correctly.
- **`parseLintErrorCount` for Rust** — cargo clippy NDJSON output is now parsed line-by-line for `compiler-message` entries at level `error`.
- **`parseLintErrorCount` for C#** — `dotnet build` output is parsed for `error CS` lines to count compile errors.

---

## [0.5.0] — 2026-06-20

### Added

#### Workspace mode

- **Workspace mode** — a single aaid project can now span multiple apps or microservices. Enable with `workspace: true` + an `apps:` list in `aaid.config.yaml`. Each app entry has its own `name`, `path` (relative to workspace root), `language`, and `framework`. Fully backwards compatible — single-app projects are completely unchanged.

- **`aaid init` workspace wizard** — when you answer "Is this a workspace?" during `aaid init`, a loop-style wizard collects each app's name, path, language, and framework. The generated `aaid.config.yaml` captures the full workspace structure.

- **`aaid init --hook-only`** — install the git pre-commit hook in any repo without running a full init. Useful for legacy repos cloned into a workspace. Reads an existing `aaid.config.yaml` and installs a workspace-aware hook if applicable.

- **`aaid init --add-service`** — append a new app/service to an existing workspace config without re-running the full wizard. Prompts for name, path, language, and framework, then updates `aaid.config.yaml` in place.

- **Smart workspace pre-commit hook** — in workspace mode, the generated `.git/hooks/pre-commit` uses `git diff --cached --name-only` to detect which apps have staged files and routes `aaid gate run code-standards --staged --app <name>` + `aaid gate run security-scan --staged --app <name>` to only the affected apps. Apps with no staged changes are skipped, keeping commits fast.

- **`aaid gate run --app <name>`** — scope any gate run to a single workspace app. Overrides `project.language` and `project.framework` with the app's values and, for staged mode, filters staged files to only those under the app's path. For full (non-staged) scans, `process.cwd()` is changed to the app directory so linters scan only that service.

- **Workspace-aware slash commands** — implementation commands (`/aaid-dev-story`, `/aaid-write-story`, `/aaid-generate-tests`, `/aaid-review-code`, `/aaid-debug`, `/aaid-explain-code`, `/aaid-devops`, `/aaid-k8s`, `/aaid-threat-model`, `/aaid-scaffold`, `/aaid-pattern-audit`) automatically include a workspace preamble when `aaid init` detects multiple apps. The preamble lists every app with language/framework/path and asks Claude to confirm which service to work on before proceeding. Planning commands (`/aaid-requirements`, `/aaid-architecture`, etc.) are workspace-level and have no app selector — they always apply to the project as a whole.

- **`WorkspaceApp` type and helpers** — new exported type `WorkspaceApp` in `config.types.ts`. Helpers: `isWorkspace(config)` — true when workspace mode is active with at least one app; `getApp(config, name)` — find an app by name; `resolveArtifactRoot(config, category, appName?)` — returns the correct artifact directory (planning artifacts → workspace root, implementation artifacts → `{app.path}/aaid_artifacts`); `appLabel(app)` — human-readable `"name  language/framework  →  path"` string.

- **`aaid status` workspace dashboard** — the status view now shows `Mode: workspace (N services)` with a bullet list of all apps (name, stack, path) instead of the single language/framework line. No change for single-app projects.

#### Sprint & Epic CLI commands

- **`aaid epic list`** — list all epics with status, per-epic progress bar, story count (done/total), and description.
- **`aaid epic add`** — interactive wizard to create a new epic (title, description). Auto-assigns the next ID (`EPIC-001`, `EPIC-002`, …). Status defaults to `backlog`.
- **`aaid epic update <id> <status>`** — update an epic's status from the CLI. Accepts all six statuses: `backlog | in-progress | in-review | done | blocked | deferred`.
- **`aaid story add`** — interactive wizard to add a single story to the backlog without running a full sprint plan cycle. Prompts for title, epic assignment, user story fields (As a / I want / So that), and story points (Fibonacci selector). Auto-assigns the next story ID.
- **`aaid story review <id>`** — the missing `in-review` transition. Moves a story from `in-progress` → `in-review`. Previously this state existed in the type system but had no CLI command.
- **`aaid sprint velocity`** — velocity history across all completed sprints. Shows a scaled bar chart of points-per-sprint, completion date, and summary stats (average velocity, total sprints completed).

#### Velocity tracking

- **Sprint velocity recorded on `aaid sprint complete`** — when you close a sprint, the total story points of all `done` stories are calculated and saved as `velocity` on the sprint object. Also records a `completedAt` timestamp. Previously no velocity data was stored.

#### 5 new slash commands (Sprint & Tracking category)

- **`/aaid-sprint-board`** — renders the current sprint Kanban board by reading `.aaid/state.json`. Shows stories grouped by status column (Backlog / In Progress / In Review / Done / Blocked), story points, and blockers highlighted. Offers to update story statuses inline without leaving chat.
- **`/aaid-standup`** — daily standup facilitator. Reads the active sprint, produces a structured report (Yesterday / Today / Blockers / Sprint health), then accepts conversational status updates ("I finished STORY-003", "STORY-005 is blocked on X") and applies them to state.json.
- **`/aaid-epic-status`** — comprehensive epic dashboard. Reads all epics and their stories, renders per-epic progress bars with story breakdown by status, flags at-risk epics, and recommends the best epic to focus on next.
- **`/aaid-story-update`** — conversational story lifecycle management. Lists the current sprint's stories by status, accepts natural-language transitions ("STORY-001 is done", "STORY-004 needs review"), and applies all changes to state.json with a confirmation for each.
- **`/aaid-backlog-groom`** — AI-assisted backlog grooming session. Reads `backlog.md` and current story state, asks four grooming questions, then produces: stories to split (>8 pts), re-scored estimates with justifications, newly identified stories, priority-ordered top-10 list, and a backlog health assessment. Saves updated `backlog.md` and offers to sync state.json.

#### `/aaid-help` redesign

- `/aaid-help` is now fully categorized with 8 sections: Utility & Navigation, Planning & Discovery, Architecture & Design, Development, Quality & Security, DevOps & Infrastructure, Sprint & Tracking, Daily Workflow, Docs & Publishing. CLI reference is also categorized inline. Total command count: **29 slash commands**.

### Fixed

- `checkPlanningArtifacts` in `status.ts` was scanning `artifacts/planning/` (the old pre-0.3.0 path). Now correctly reads from `aaid_artifacts/planning/`.
- **`aaid story` subcommand routing** — `storyId` is now optional in the command signature so `aaid story add` (which takes no ID) works correctly alongside the ID-required subcommands.

---

## [0.4.0] — 2026-06-20

### Added

- **`/aaid-chat` slash command** — opens a grounded, open-ended conversation with a specialist agent loaded with your project context (name, language, framework, patterns, and relevant artifacts). Pick from 9 roles: PM, Architect, Senior Developer, QA Engineer, Security Engineer, DevOps Engineer, Code Reviewer, Marketing Expert, Technical Writer. Each role has a distinct persona and area of focus. No artifact is produced — this is exploratory thinking before committing to a transactional command. The agent introduces itself with a specific observation about your project and asks a single opening question to get the conversation started.

- **`/aaid-marketing` slash command** — generates a full marketing content pack after a short interview (elevator pitch, ICP, differentiator, launch stage, channels, tone, constraints). Produces: positioning statement (April Dunford frame), landing page hero copy (headline + subheadline + 3 benefits + CTA, 2 variants), Product Hunt kit (tagline variants + 260-char description + maker first comment + hunter pitch), 3-email launch sequence (pre-launch teaser, launch day, follow-up — each with subject line A/B variant + full body), social posts for each selected channel (3 LinkedIn posts, 5 Twitter/X posts, Reddit community post), 5 SEO content briefs with H2 outlines, 4-week content calendar, and a messaging cheat sheet for the team. Saves to `aaid_artifacts/planning/marketing.md`.

- **`/aaid-k8s` slash command** — generates a complete Kubernetes manifest set after a short interview (cluster environment, image, port, DB, scaling tier, storage, Ingress controller). Produces: `k8s/namespace.yaml`, `k8s/serviceaccount.yaml`, `k8s/configmap.yaml`, `k8s/secret.yaml` (template only — points to External Secrets Operator or Sealed Secrets), `k8s/deployment.yaml` (RollingUpdate, zero-downtime, non-root, readOnlyRootFilesystem, liveness/readiness probes, topology spread), `k8s/service.yaml`, `k8s/ingress.yaml` (nginx-ingress / Traefik / ALB), `k8s/hpa.yaml` (autoscaling/v2, CPU+memory, configurable scale-up/down behaviour), `k8s/pdb.yaml`, `k8s/networkpolicy.yaml` (default-deny ingress), `k8s/kustomization.yaml`, and optionally `k8s/pvc.yaml` if persistent storage is requested.

- **`/aaid-scaffold` slash command** — applies a design pattern layer (clean-architecture, hexagonal, CQRS, event-driven, repository, MVC, microservices) on top of your project. For empty projects, guides you to run the official framework CLI first (`create-next-app`, `@nestjs/cli new`, `django-admin startproject`, etc.) then applies the architecture layer. Generates all layer folders and concrete starter files with idiomatic, framework-aware code. Saves a scaffold summary to `aaid_artifacts/planning/scaffold.md`.
- **`/aaid-pattern-audit` slash command** — audits your existing codebase against its target architecture pattern. Scores 6 dimensions (layer structure, dependency direction, abstraction boundaries, single responsibility, naming conventions, business logic leakage), lists every violation with file path and line, identifies missing pieces, and produces an ordered migration roadmap. Saves to `aaid_artifacts/planning/pattern-audit.md`.
- **`/aaid-devops` expanded deploy targets** — the deploy job now generates real, copy-paste-ready deploy steps for every target rather than a placeholder: Fly.io (`flyctl deploy --remote-only`), Railway (`railway up`), AWS ECS (`aws ecs update-service` + wait for stability), Kubernetes (`kubectl set image` + rollout status), DigitalOcean App Platform (REST API call), Render (REST API call), and Bare VPS (`appleboy/ssh-action` with docker pull + restart + image prune). Each target lists the exact GitHub Secrets required and any prerequisites.

- **`/aaid-devops` stack notes fixed and expanded** — `stackNotes` keys updated from React/Vue/Laravel to language keys (TypeScript, Python, PHP, Java). Added complete notes for Go (`scratch`/`alpine` runtime, `golangci-lint`, `govulncheck`), Ruby (Puma, `bundle audit`), Rust (`alpine` runtime, `cargo audit`), and C# (`mcr.microsoft.com/dotnet/aspnet:8.0-alpine`, `dotnet list package --vulnerable`).

- **`/aaid-devops` branch protection guidance** — a new "Branch Protection" section in the generated Deployment Checklist explains why the pre-commit hook alone is insufficient (it can be bypassed with `--no-verify`) and walks through enabling GitHub branch protection rules to make CI status checks mandatory before merge.

- **Two-level language + framework selection in `aaid init`** — replaced the single flat `stack` prompt with `Primary language` (TypeScript, Python, Java, PHP, Go, C#, Ruby, Rust) followed by a dynamically filtered `Framework` list (e.g., TypeScript → React / Next.js / Vue / NestJS / Express / Fastify / Angular / Svelte / None). Covers 8 languages and 20+ frameworks.
- **New language support in quality gates** — code-standards, security-scan, and test-coverage gates now support Go (`golangci-lint`), Ruby (`rubocop`), Rust (`cargo clippy`), and C# alongside the existing TypeScript/Python/Java/PHP support. Banned patterns and skip-detection added for all new languages.
- **`--staged` flag on quality gates** — `aaid gate run code-standards --staged` and `aaid gate run security-scan --staged` scan only git-staged files. Runs in under 2 seconds — designed for pre-commit hook use.
- **Git pre-commit hook auto-install** — `aaid init` now asks "Install git pre-commit hook?" (default: yes). If yes, writes `.git/hooks/pre-commit` that runs staged gate checks on every `git commit`. Secrets and banned patterns are caught before they enter git history.

### Changed

- **`aaid.config.yaml` schema** — `project.stack` replaced by `project.language` + `project.framework` (e.g., `language: typescript`, `framework: nestjs`). Gate tooling keys on language; agent prompts receive a human-readable label (`TypeScript (NestJS)`).
- **Updated recommended flows in `/aaid-help`** — greenfield flow now includes `/aaid-scaffold`; existing-project flow now includes `/aaid-pattern-audit`.

---

## [0.3.0] — 2026-06-18

### Added

- **`/aaid-publish` slash command** — converts any artifact markdown file to a formatted HTML document. Lists available files in `aaid_artifacts/`, asks which template to use (default, custom style instructions, or your own file), converts markdown to clean HTML, injects into template, saves to `aaid_artifacts/exports/`. Open in browser and print to PDF.
- **Default HTML template** — `aaid_artifacts/templates/default.html` is created automatically during `aaid init`. Professional cover page, clean typography, print-optimised CSS. Replace it with your own branded template — the `{{title}}`, `{{project_name}}`, `{{date}}`, and `{{content}}` placeholders are all that's required.
- **`/aaid-help` slash command** — lists all 18 slash commands in a reference table with descriptions, output files, recommended starting flow, and CLI equivalents. Run it any time you need a quick reference.
- **Per-agent model selection** (`model_overrides` in `aaid.config.yaml`) — assign different models to different agents for cost control; e.g. Opus for security/architect, Haiku for docs/devops. CLI mode only; chat users use their Pro subscription model.
- **`aaid migrate`** — brownfield onboarding CLI command; scans an existing codebase (package manifests, README, source structure, entry points) and uses the configured AI to generate `requirements.md`, `architecture.md`, and `backlog.md`. Use `--artifacts requirements,architecture` to generate a subset.
- **`/aaid-migrate` slash command** — the chat-mode equivalent of `aaid migrate`. Claude Code reads your actual source files, interviews you about the project, then generates and saves all three planning artifacts. Significantly more thorough than the CLI version because Claude can read the full source directly.
- **Gate bypass with audit trail** — `aaid gate skip <name> --reason "..." [--expires YYYY-MM-DD]` records a bypass in `.aaid/state.json`; bypassed gates are skipped (not failed) when next run. `aaid gate list-bypasses` shows all bypasses with active/expired status. Active bypasses appear as warnings in `aaid status`.
- **`aaid gate` subcommands** — gate command restructured to `gate run <name>`, `gate skip <name>`, `gate list-bypasses` for clarity and extensibility.
- **Prototype/spike mode in `/aaid-dev-story`** — first question now asks whether the story is production-bound or a prototype/spike; relaxes quality requirements for spikes so Claude doesn't over-engineer learning experiments.

### Changed

- **All generated artifacts moved to `aaid_artifacts/`** — previously `artifacts/`. Keeps aaid-generated content clearly separated from your project's own files. New sub-structure: `planning/`, `tracking/stories/`, `implementation/`, `docs/` (for API reference and generated guides).
- **CLI binary renamed from `aaidlc` to `aaid`** — the installed command is now `aaid` (`aaid init`, `aaid run pm`, `aaid gate run all`). The `aaidlc` alias is retained for backward compatibility and `npx aaidlc` invocations. The npm package name (`npm install -g aaidlc`) is unchanged.

### Fixed

- `runDevStory` in `run.ts` was missing the `base_url` argument when creating the AI client for openai-compatible providers — now passes `config.agents.base_url` correctly.

---

## [0.1.0] — 2026-06-16

### Added

- **Core CLI** — `aaidlc init`, `aaidlc run`, `aaidlc gate`, `aaidlc status`, `aaidlc sprint`, `aaidlc story`, `aaidlc skill` commands
- **8 specialised SDLC agents** — PM, Architect, Dev, QA, Security, Reviewer, Docs, DevOps
- **4 enforced quality gates** — design-review, code-standards, test-coverage, security-scan
- **Multi-LLM support** — Claude (Anthropic), OpenAI, Google Gemini, and any OpenAI-compatible provider (Ollama, Groq, Mistral, Together AI)
- **16 Claude Code slash commands** — generated into `.claude/commands/` by `aaidlc init` for chat-mode use without an API key
- **Context carryover** — every agent receives the full output history of all prior phases
- **Artifact management** — structured `aaid_artifacts/planning/`, `aaid_artifacts/tracking/`, `aaid_artifacts/implementation/` directories
- **Sprint tracking** — sprint plan, board view, progress reporting, story lifecycle management
- **Skill commands** — portable AI prompts usable in CLI or any AI chat interface
- **Gate: design-review** — ADR existence, pattern documentation, god object detection, API contracts, data model, README and CHANGELOG validation
- **Gate: code-standards** — ESLint / Ruff / phpcs / Checkstyle integration, banned pattern scanning (`:any`, `@ts-ignore`, `eval()`, `dangerouslySetInnerHTML`, `SELECT *`), N+1 query detection
- **Gate: test-coverage** — test file presence per source file, 80% line coverage threshold, unjustified skip detection, empty test file detection
- **Gate: security-scan** — secret detection (AWS, GitHub, Stripe, JWT, DB credentials), banned security patterns, security header middleware check, native dependency audit (`npm audit`, `pip-audit`, `composer audit`), security agent coverage check
- **Stack support** — TypeScript, React, Vue, Python, Laravel, Java
- **Interactive init wizard** — provider selection, model selection, API key configuration, base URL for local models
