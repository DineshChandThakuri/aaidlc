# Changelog

All notable changes to aaidlc are documented here.

Format follows [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).
Versioning follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
