# Changelog

All notable changes to aaidlc are documented here.

Format follows [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).
Versioning follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
