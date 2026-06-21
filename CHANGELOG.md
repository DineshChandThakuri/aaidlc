# Changelog

All notable changes to aaidlc are documented here.

Format follows [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).
Versioning follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
