# aaidlc — Agentic AI Development Life Cycle

[![npm version](https://img.shields.io/npm/v/aaidlc.svg)](https://www.npmjs.com/package/aaidlc)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Node.js](https://img.shields.io/badge/node-%3E%3D18.0.0-brightgreen)](https://nodejs.org)

**aaidlc** is a developer CLI that brings structured, multi-agent AI assistance to every phase of the software development life cycle — from requirements through deployment — with enforced quality gates that block bad code before it ships.

Unlike general-purpose AI chat, aaidlc uses **specialized agents** for each SDLC phase, **carries full project context** forward across every phase, and **enforces non-negotiable quality standards** automatically. It works with Claude, OpenAI, Google Gemini, or any local model via Ollama.

---

## Table of Contents

- [How it works](#how-it-works)
- [Prerequisites](#prerequisites)
- [Installation](#installation)
- [Quick Start](#quick-start)
- [Two Modes](#two-modes)
- [Supported AI Providers](#supported-ai-providers)
- [Project Structure](#project-structure)
- [The SDLC Pipeline](#the-sdlc-pipeline)
- [CLI Reference](#cli-reference)
- [Chat Mode — Slash Commands](#chat-mode--slash-commands)
- [Configuration Reference](#configuration-reference)
- [Quality Gates](#quality-gates)
- [Supported Stacks](#supported-stacks)
- [Troubleshooting](#troubleshooting)
- [Contributing](#contributing)
- [License](#license)

---

## How it works

```
Your project
     │
     ▼
aaidlc init
     │
     ▼
┌─────────────────────────────────────────────────────────────────┐
│                        SDLC Pipeline                            │
│                                                                 │
│  PM Agent  →  Architect  →  Dev Agent  →  QA  →  Security     │
│    │              │             │          │         │          │
│    ▼              ▼             ▼          ▼         ▼          │
│  requirements  architecture  source     tests    audit          │
│  brd           adrs          test files coverage threat-model   │
│  prd           patterns      impl notes                         │
│  backlog                                                        │
│                                                                 │
│  ◄──── Every agent sees ALL prior phase outputs ────►           │
│                                                                 │
│  ┌──────────────────────────────────────────────────┐          │
│  │              Quality Gates (blocking)             │          │
│  │  design-review · code-standards · test-coverage  │          │
│  │  security-scan                                    │          │
│  └──────────────────────────────────────────────────┘          │
└─────────────────────────────────────────────────────────────────┘
     │
     ▼
artifacts/ committed to your repo
```

**Context carryover** is what makes aaidlc different. When the dev agent implements a story, it already knows your requirements, architecture decisions, design patterns, and every prior phase output. No copy-pasting context between chat windows.

**Quality gates** are not suggestions. They run real tools against real code — ESLint, coverage reports, `npm audit`, secret scanners — and block the pipeline on failure with specific remediation steps.

---

## Prerequisites

- **Node.js** 18.0.0 or higher
- **An AI provider API key** — or a local model via Ollama (no key needed)
- **A project directory** — works with new projects and existing codebases

---

## Installation

```bash
# Install globally
npm install -g aaidlc

# Or use without installing
npx aaidlc init
```

---

## Quick Start

```bash
# 1. Navigate to your project
cd my-project

# 2. Initialise aaidlc
aaidlc init

# 3. Set your API key (example for Claude)
export ANTHROPIC_API_KEY=sk-ant-...

# 4. Run the first agent
aaidlc run pm --task requirements --product "Describe your product here"

# 5. Check what was generated
aaidlc status
```

The wizard during `aaidlc init` asks for your project name, tech stack, design patterns, and AI provider. Everything else is automatic.

---

## Two Modes

aaidlc works in two distinct modes. You can use either or mix them on the same project.

### Mode A — CLI Mode

Runs agents programmatically via the terminal. Requires an API key for your chosen AI provider. Each `aaidlc run` command invokes an AI agent, writes the output to `artifacts/`, updates state, and triggers the relevant quality gates.

```bash
aaidlc run pm --task requirements
aaidlc run architect
aaidlc run dev --story E-01-01
```

Best for: automated pipelines, CI/CD integration, batch processing of multiple stories.

### Mode B — Chat Mode (Claude Code)

Uses Claude Code's slash command system. No API key needed — works with a Claude Pro subscription via the Claude Code VS Code extension or desktop app. After `aaidlc init`, 16 slash commands appear in your Claude Code chat.

```
/aaidlc-requirements
/aaidlc-architecture
/aaidlc-dev-story
```

Claude interviews you, generates the output, and **saves the files to your project automatically** using its built-in file tools. No copy-pasting.

Best for: interactive work, single-developer projects, users who prefer conversational AI.

---

## Supported AI Providers

aaidlc works with any of the following providers. Select your provider during `aaidlc init`.

| Provider | Models | API Key Variable | Notes |
|---|---|---|---|
| **Claude** (Anthropic) | claude-sonnet-4-6, claude-opus-4-8, claude-haiku-4-5 | `ANTHROPIC_API_KEY` | Default — recommended |
| **OpenAI** | gpt-4o, gpt-4o-mini, o3, o3-mini | `OPENAI_API_KEY` | |
| **Google Gemini** | gemini-2.5-pro, gemini-2.5-flash | `GOOGLE_API_KEY` | |
| **Ollama** (local) | llama3.2, mistral, qwen2.5-coder, phi-4 | None required | Free, runs on your machine |
| **Groq** | llama-3.3-70b, mixtral-8x7b | `GROQ_API_KEY` | OpenAI-compatible |
| **Mistral** | mistral-large, codestral | `MISTRAL_API_KEY` | OpenAI-compatible |
| **Together AI** | various | `TOGETHER_API_KEY` | OpenAI-compatible |

### Setting up Ollama (local, no API key)

```bash
# Install Ollama from https://ollama.com
ollama pull llama3.2

# During aaidlc init, select:
# > AI provider: OpenAI-compatible (Ollama, Groq, Mistral, Together...)
# > Model name: llama3.2
# > API base URL: http://localhost:11434/v1   (default)
# > API key env: (leave blank)
```

---

## Project Structure

Running `aaidlc init` creates the following in your project root:

```
your-project/
│
├── aaid.config.yaml               ← Project configuration (commit this)
│
├── .aaid/
│   └── state.json                 ← Phase & sprint state tracker (gitignored)
│
├── .claude/
│   └── commands/                  ← Claude Code slash commands (16 files)
│       ├── aaidlc-requirements.md
│       ├── aaidlc-brd.md
│       ├── aaidlc-prd.md
│       ├── aaidlc-backlog.md
│       ├── aaidlc-competitor-analysis.md
│       ├── aaidlc-gtm.md
│       ├── aaidlc-architecture.md
│       ├── aaidlc-write-story.md
│       ├── aaidlc-dev-story.md
│       ├── aaidlc-generate-tests.md
│       ├── aaidlc-review-code.md
│       ├── aaidlc-threat-model.md
│       ├── aaidlc-generate-docs.md
│       ├── aaidlc-devops.md
│       ├── aaidlc-debug.md
│       └── aaidlc-explain-code.md
│
└── artifacts/                     ← All AI-generated outputs (commit these)
    │
    ├── planning/                  ← Strategic & technical documents
    │   ├── requirements.md        ← Product requirements (from PM agent)
    │   ├── brd.md                 ← Business Requirements Document
    │   ├── prd.md                 ← Product Requirements Document
    │   ├── backlog.md             ← Full product backlog with epics & stories
    │   ├── architecture.md        ← System architecture & design decisions
    │   ├── competitor-analysis.md ← Market & competitor research
    │   ├── gtm.md                 ← Go-to-market strategy
    │   └── adrs/                  ← Architecture Decision Records
    │       ├── ADR-001-database-choice.md
    │       └── ADR-002-auth-strategy.md
    │
    ├── tracking/
    │   └── stories/               ← Individual story files
    │       ├── E-01-01.md         ← Story: user login
    │       ├── E-01-02.md         ← Story: password reset
    │       └── E-02-01.md         ← Story: payment checkout
    │
    └── implementation/
        └── 2026-06-16/            ← Dated folders per implementation session
            ├── E-01-01-impl.md    ← Implementation notes & AC status per story
            ├── code-review.md     ← Code review output
            └── debug-report.md    ← Debug session reports
```

### What each folder is for

**`aaid.config.yaml`** — The single source of truth for your project configuration. Commit this to your repository. Controls which agents run, which AI provider is used, and all gate thresholds.

**`.aaid/state.json`** — Tracks the current SDLC phase, sprint state, story statuses, and gate results. Automatically gitignored. Rebuilt from artifacts if lost.

**`.claude/commands/`** — Markdown files that become slash commands in Claude Code. Each file is a structured prompt template. Type `/aaidlc-requirements` in Claude Code chat to invoke it.

**`artifacts/planning/`** — Every strategic and technical document generated by the PM and Architect agents. These are plain Markdown files — readable, diffable, committable.

**`artifacts/tracking/stories/`** — One file per story, in the format `E-[epic]-[story].md`. Contains the user narrative, acceptance criteria, story points, and current status.

**`artifacts/implementation/`** — Daily-dated folders containing implementation notes, code review results, and debug reports. Gives you a full audit trail of what was built and when.

---

## The SDLC Pipeline

### Phase 1 — Discovery (optional)

```bash
aaidlc run pm --task competitor-analysis --product "Your product"
aaidlc run pm --task gtm
```

Generates market research and go-to-market strategy. Optional phases — skip for internal tools or existing products.

### Phase 2 — Planning

```bash
aaidlc run pm --task requirements --product "Your product description"
aaidlc run pm --task brd
aaidlc run pm --task prd
aaidlc run pm --task backlog
```

Each task reads all prior outputs automatically. The backlog agent produces a full sprint-ready backlog with epics, stories, acceptance criteria, and story point estimates.

### Phase 3 — Architecture

```bash
aaidlc run architect
```

Reads requirements, BRD, and PRD. Produces the architecture document and Architecture Decision Records. Triggers the **design-review gate** — blocks if ADRs are missing, patterns undocumented, or no API contracts defined.

### Phase 4 — Development

```bash
# Implement a specific story
aaidlc run dev --story E-01-01

# Or use chat mode for interactive implementation
# → /aaidlc-dev-story in Claude Code
```

The dev agent reads the story, the full architecture, and all prior context. It produces a source file, a test file, and an implementation record. Triggers **code-standards**, **test-coverage**, and **security-scan** gates on each story.

### Phase 5 — Review & Quality

```bash
aaidlc run qa
aaidlc run security
aaidlc run reviewer
```

Each agent produces a structured report. The reviewer agent checks against your project's specific standards and prior architectural decisions.

### Phase 6 — Shipping

```bash
aaidlc run docs
aaidlc run devops
```

Docs agent generates README updates, API documentation, and changelogs. DevOps agent generates CI/CD workflows, Dockerfiles, and environment configuration.

---

## CLI Reference

### Project commands

```bash
aaidlc init                          # Scaffold aaidlc in your project
aaidlc status                        # Full project status dashboard
```

### Agent commands

```bash
# PM agent — planning tasks
aaidlc run pm --task requirements
aaidlc run pm --task brd
aaidlc run pm --task prd
aaidlc run pm --task backlog
aaidlc run pm --task competitor-analysis --product "product name"
aaidlc run pm --task gtm

# Other agents
aaidlc run architect
aaidlc run dev --story E-01-01
aaidlc run qa
aaidlc run security
aaidlc run reviewer
aaidlc run docs
aaidlc run devops
```

### Gate commands

```bash
aaidlc gate design-review            # Run design review gate only
aaidlc gate code-standards           # Run code standards gate only
aaidlc gate test-coverage            # Run test coverage gate only
aaidlc gate security-scan            # Run security scan gate only
aaidlc gate all                      # Run all gates
```

### Sprint commands

```bash
aaidlc sprint plan                   # Propose sprint from backlog
aaidlc sprint status                 # View sprint board
aaidlc sprint progress               # Coverage % by epic and sprint
aaidlc sprint complete               # Close sprint, handle incomplete stories
aaidlc sprint defer E-01-02 "reason" # Defer a story with a reason
```

### Story commands

```bash
aaidlc story start E-01-01           # Mark story in progress
aaidlc story done E-01-01            # Mark story complete
aaidlc story block E-01-01 "reason"  # Mark story blocked
```

### Skill commands

Skills are portable AI prompts that work without a config file. Use them standalone or paste the output into any AI chat.

```bash
aaidlc skill list                                    # List all skills
aaidlc skill write-story "user login with OAuth"    # Generate a story
aaidlc skill design-architecture "payment service"  # Architecture prompt
aaidlc skill generate-tests src/payments.ts         # Test generation
aaidlc skill review-code src/                       # Code review
aaidlc skill threat-model                           # Security threat model
aaidlc skill generate-docs "UserService"            # Documentation
aaidlc skill competitor-analysis "product name"     # Market research
aaidlc skill gtm "product name"                     # GTM strategy
```

---

## Chat Mode — Slash Commands

After `aaidlc init`, 16 slash commands are available in Claude Code. Type them directly in the Claude Code chat panel in VS Code or the desktop app.

**No API key required** — chat mode uses your Claude Pro subscription.

### Planning commands

| Command | What it does | Output |
|---|---|---|
| `/aaidlc-requirements` | Interviews you about your product, generates requirements | `artifacts/planning/requirements.md` |
| `/aaidlc-brd` | Generates Business Requirements Document | `artifacts/planning/brd.md` |
| `/aaidlc-prd` | Generates Product Requirements Document | `artifacts/planning/prd.md` |
| `/aaidlc-backlog` | Generates full product backlog with epics and stories | `artifacts/planning/backlog.md` |
| `/aaidlc-competitor-analysis` | Market and competitor research | `artifacts/planning/competitor-analysis.md` |
| `/aaidlc-gtm` | Go-to-market strategy | `artifacts/planning/gtm.md` |

### Design commands

| Command | What it does | Output |
|---|---|---|
| `/aaidlc-architecture` | System architecture, ADRs, data model, API contracts | `artifacts/planning/architecture.md` |

### Development commands

| Command | What it does | Output |
|---|---|---|
| `/aaidlc-write-story` | Interviews you and creates a story card | `artifacts/tracking/stories/[ID].md` |
| `/aaidlc-dev-story` | Implements a story — source file + test file + impl record | Saved to your source paths |
| `/aaidlc-generate-tests` | Generates a complete test suite for a source file | Saved to test path |

### Quality commands

| Command | What it does | Output |
|---|---|---|
| `/aaidlc-review-code` | Code review against your project standards | `artifacts/implementation/[date]/code-review.md` |
| `/aaidlc-threat-model` | OWASP-structured threat model for your system | `artifacts/planning/threat-model.md` |

### Operations commands

| Command | What it does | Output |
|---|---|---|
| `/aaidlc-generate-docs` | README, API reference, CHANGELOG, CONTRIBUTING | Multiple files |
| `/aaidlc-devops` | CI/CD pipeline, Dockerfile, docker-compose, .env.example | Infrastructure files |

### Daily commands

| Command | What it does | Output |
|---|---|---|
| `/aaidlc-debug` | Structured debug report for an error or issue | `artifacts/implementation/[date]/debug-report.md` |
| `/aaidlc-explain-code` | Explains a codebase section — no file saved | Chat response only |

### How slash commands work

Each command interviews you with targeted questions before generating output. For example, `/aaidlc-dev-story` asks:

1. The story (user narrative + acceptance criteria)
2. The source file path to create or modify
3. Any interfaces or base classes to implement
4. External dependencies to use
5. Related completed stories for context

Then it generates the source file, test file, and implementation record — and saves all three automatically using Claude Code's file tools.

---

## Configuration Reference

`aaid.config.yaml` is created in your project root by `aaidlc init`. Every option is shown below with its default value.

```yaml
project:
  name: "my-project"
  stack: typescript       # typescript | react | vue | python | laravel | java
  patterns:
    - clean-architecture  # applied by all agents as the design standard
    - repository          # additional pattern for code generation

agents:
  enabled:
    - pm
    - architect
    - dev
    - qa
    - security
    - reviewer
    - docs
    - devops

  # AI provider — choose one
  ai_provider: claude     # claude | openai | gemini | openai-compatible

  # Model for selected provider
  model: claude-sonnet-4-6

  # Environment variable that holds your API key
  api_key_env: ANTHROPIC_API_KEY

  # Required only for openai-compatible providers (Ollama, Groq, Mistral, etc.)
  # base_url: "http://localhost:11434/v1"

standards:
  enforce: strict         # strict | warn | off
  rules:
    - typescript.standards  # built-in ruleset for your stack

gates:
  maxRetries: 3           # how many times an agent retries after gate failure

  design_review:
    enabled: true
    blocking: true
    require_adr: true     # ADR must exist before development can start

  code_standards:
    enabled: true
    blocking: true
    max_lint_errors: 0    # zero tolerance
    max_complexity: 10    # cyclomatic complexity limit

  test_coverage:
    enabled: true
    blocking: true
    minimum_coverage: 80  # percentage
    require_unit_tests: true
    require_integration_tests: true

  security_scan:
    enabled: true
    blocking: true
    fail_on:
      - critical
      - high               # medium and low are warnings only

# Optional: enable discovery phases
discovery:
  competitor_analysis: false
  gtm_strategy: false
```

### Provider configuration examples

**Claude (default)**
```yaml
agents:
  ai_provider: claude
  model: claude-sonnet-4-6
  api_key_env: ANTHROPIC_API_KEY
```

**OpenAI**
```yaml
agents:
  ai_provider: openai
  model: gpt-4o
  api_key_env: OPENAI_API_KEY
```

**Google Gemini**
```yaml
agents:
  ai_provider: gemini
  model: gemini-2.5-pro
  api_key_env: GOOGLE_API_KEY
```

**Ollama (local — no API key)**
```yaml
agents:
  ai_provider: openai-compatible
  model: llama3.2
  base_url: "http://localhost:11434/v1"
```

**Groq**
```yaml
agents:
  ai_provider: openai-compatible
  model: llama-3.3-70b-versatile
  api_key_env: GROQ_API_KEY
  base_url: "https://api.groq.com/openai/v1"
```

---

## Quality Gates

Quality gates run automatically when agents complete their work. A failed gate blocks the pipeline and returns specific remediation steps. Agents retry up to `maxRetries` times before marking a story blocked.

### Gate 1 — Design Review

Runs after the architecture phase. Checks the architecture document, not code.

| Check | What it verifies | Severity |
|---|---|---|
| ADR exists | At least one Architecture Decision Record in `artifacts/planning/adrs/` | High |
| Patterns documented | Every pattern in your config is mentioned in the architecture output | High |
| No god objects | No component has more than 5 listed responsibilities | Medium |
| API contracts | Architecture output contains endpoint / OpenAPI / contract definitions | Medium |
| Data model | Architecture output contains schema / entity / database design | Medium |
| README exists | `README.md` present in project root with ≥ 10 non-empty lines | High |
| CHANGELOG exists | `CHANGELOG.md` present with at least one dated entry | High |

### Gate 2 — Code Standards

Runs after the development phase. Checks your actual source files.

| Check | What it verifies | Severity |
|---|---|---|
| Lint | Runs your stack's linter (`eslint`, `ruff`, `phpcs`, `checkstyle`) — zero errors required | High |
| Banned patterns | Language-specific anti-patterns: `: any`, `@ts-ignore`, `eval()`, `dangerouslySetInnerHTML`, `v-html`, `SELECT *` | High |
| N+1 queries | Detects database query calls inside loop constructs | High |

**Banned patterns by stack:**

| Stack | Banned |
|---|---|
| TypeScript | `: any`, `@ts-ignore`, `eval()`, `SELECT *` |
| React | `: any`, `dangerouslySetInnerHTML`, `eval()` |
| Vue | `: any`, `v-html=`, `eval()` |
| Python | `eval()`, `exec()`, `print()` in production code, `SELECT *` |
| Laravel | SQL string concatenation with variables, `eval()`, `SELECT *` |
| Java | `System.out.print`, `Runtime.exec()`, `SELECT *` |

### Gate 3 — Test Coverage

Runs after the testing phase. Checks your test files and coverage report.

| Check | What it verifies | Severity |
|---|---|---|
| Test files exist | Every source file has a corresponding `.test.ts` / `.spec.ts` file | High |
| Coverage threshold | `coverage/coverage-summary.json` shows ≥ 80% line coverage | High |
| No unjustified skips | `it.skip()` / `test.skip()` must have a `//` justification comment | Medium |
| No empty test files | Every test file contains at least one `expect` / `assert` / `toBe` | Medium |

To generate the coverage report: `npx jest --coverage`

### Gate 4 — Security Scan

Runs after the security phase. Three independent tiers.

| Check | What it verifies | Severity |
|---|---|---|
| Secret detection | AWS keys, GitHub tokens, private keys, DB URLs with credentials, API keys, Stripe keys | Critical |
| Banned security patterns | `eval()`, SQL string concat, `innerHTML =`, `document.write()`, shell exec concat | Critical / High |
| Security headers | Checks for `helmet` (Node), `flask-talisman` (Python), `SecureHeaders` (Laravel), Spring Security headers (Java) | High |
| Dependency audit | Runs `npm audit` / `pip-audit` / `composer audit` — fails on vulnerabilities | High |
| Security agent coverage | Verifies security report covers OWASP, authentication, input validation, threat model | Medium |

---

## Supported Stacks

| Stack | Linter | Test runner | Dependency audit |
|---|---|---|---|
| TypeScript | ESLint + @typescript-eslint | Jest / Vitest | npm audit |
| React | ESLint + @typescript-eslint | Jest + React Testing Library | npm audit |
| Vue | ESLint + @typescript-eslint | Vitest + Vue Test Utils | npm audit |
| Python | Ruff | pytest | pip-audit |
| Laravel | PHP CS Fixer / phpcs | PHPUnit + Pest | composer audit |
| Java | Checkstyle | JUnit 5 + Mockito | OWASP Dependency Check |

---

## Troubleshooting

### `No aaid.config.yaml found`

You are running an `aaidlc` command outside a project that has been initialised. Run `aaidlc init` first, or `cd` into your project directory.

### `Missing API key. Set the ANTHROPIC_API_KEY environment variable`

Export your API key before running CLI mode:

```bash
export ANTHROPIC_API_KEY=sk-ant-...   # Claude
export OPENAI_API_KEY=sk-...          # OpenAI
export GOOGLE_API_KEY=AIza...         # Gemini
```

For permanent setup, add the export to your shell profile (`.bashrc`, `.zshrc`, or Windows environment variables).

### Gate fails immediately with `eslint is not installed`

aaidlc runs your project's own linter. Install ESLint in your project:

```bash
npm install --save-dev eslint @typescript-eslint/parser @typescript-eslint/eslint-plugin
```

### Gate fails with `No coverage report found`

Run your test suite with coverage before running the gate:

```bash
npx jest --coverage
```

The gate reads `coverage/coverage-summary.json`. Ensure your Jest config has `coverageReporters: ['json-summary']`.

### `openai-compatible` provider returns connection refused

If using Ollama, make sure the Ollama server is running:

```bash
ollama serve
```

Then verify the model is pulled: `ollama list`

### State gets out of sync

If `.aaid/state.json` is corrupted or deleted, reset it:

```bash
aaidlc init --reset-state
```

This reinitialises the state file without touching your artifacts or config.

---

## Contributing

1. Fork and clone the repository
2. `npm install`
3. `npm run build` — must produce zero TypeScript errors
4. `npm test` — all tests must pass
5. `npm run lint` — zero ESLint errors
6. Open a pull request with a description of what changed and why

Please follow [Conventional Commits](https://www.conventionalcommits.org/) for commit messages:

```
feat: add support for new provider
fix: resolve gate false positive on empty src directory
docs: update configuration reference
```

---

## License

MIT — see [LICENSE](LICENSE) for details.

---

*Built for engineering teams that want AI assistance with guardrails, not AI assistance that ships broken code.*
