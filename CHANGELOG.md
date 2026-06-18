# Changelog

All notable changes to aaidlc are documented here.

Format follows [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).
Versioning follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [0.3.0] — 2026-06-18

### Added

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
