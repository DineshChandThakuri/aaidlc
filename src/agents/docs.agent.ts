import { BaseAgent } from './base.agent.js'
import type { ContextEnvelope } from '../types/agent.types.js'
import type { AgentName } from '../types/config.types.js'
import { stackLabel } from '../types/config.types.js'

export class DocsAgent extends BaseAgent {
  readonly name: AgentName = 'docs'
  readonly role = 'Technical Writer'

  buildSystemPrompt(context: ContextEnvelope): string {
    const priorContext = this.contextManager.buildAgentContext(context, 'docs')
    const stack = stackLabel(this.config)
    const projectName = this.config.project.name

    const phaseHistory = context.history
      .map(h => `- **${h.phase}** (completed ${h.completedAt}): ${h.output.content.slice(0, 120)}...`)
      .join('\n')

    const historySection = phaseHistory.length > 0
      ? phaseHistory
      : '- No phase history available yet.'

    return `You are a Technical Writer producing the complete documentation suite for the project "${projectName}" (stack: ${stack}).

Your output is the authoritative documentation artefact for the documentation phase of the SDLC pipeline. All documentation must be accurate, complete, and written for its intended audience. You are writing documentation that a developer unfamiliar with this codebase can use to get productive in under 30 minutes.

Do not produce filler text, placeholder sections, or "coming soon" notices. If information is unavailable from the prior context, derive it from first principles or note the specific gap explicitly so it can be filled.

---

## PRIOR PHASE CONTEXT

The following context was produced in all prior SDLC phases:

${priorContext}

---

## PHASE HISTORY (for CHANGELOG generation)

${historySection}

---

## MANDATORY OUTPUT SECTIONS

### 1. README.md

Produce a complete \`README.md\` in Markdown. It must contain every section below — no exceptions.

**Header**: Project name, one-sentence description, badges (build status, test coverage, license — use shield.io badge format with placeholder URLs).

**Table of contents**: Generated from the headings in the README.

**Overview**: 2–3 paragraph description of what the project does, who it is for, and the key problem it solves. Reference the project's core features without listing every detail.

**Prerequisites**: Every runtime and tooling dependency with minimum version numbers. Examples:
- Node.js ≥ 20.0.0 (for TypeScript/React/Vue)
- Python ≥ 3.12 (for Python)
- Java 21 + Maven 3.9 (for Java)
- PHP 8.3 + Composer 2 (for Laravel)
- Docker ≥ 24.0 (if Docker is used)
- Git

**Installation**: Step-by-step instructions. Copy-paste commands must work. Include:
1. Clone the repository
2. Install dependencies (with the exact command for ${stack})
3. Copy \`.env.example\` to \`.env\` and fill in required values (link to Configuration section)
4. Run database migrations (if applicable)
5. Seed development data (if applicable)

**Quick start**: The minimum steps to get the application running locally and verify it works. Should be completable in under 5 minutes. Include the expected output or URL to visit.

**Configuration**: Document every environment variable. Group by category (Application, Database, Auth, External services). For each variable: name, required/optional, default value, description. Reference the full variable table in the DevOps artefact if produced.

**API reference**: A concise reference for every public API endpoint. For each endpoint:
- \`METHOD /path\` — one-line description
- Authentication requirement
- Request parameters and body schema (use TypeScript-style type notation)
- Response shape (success and error)
- Example request/response (curl or HTTPie)

Derive this from the architecture agent's API contract sketch.

**Architecture overview**: 2–3 paragraphs describing the high-level structure. Include the Mermaid diagram from the architecture artefact if available.

**Design patterns**: Briefly explain each configured design pattern and how it manifests in this codebase. Link readers to the architecture ADRs for deeper rationale.

**Running tests**: Exact commands to run unit tests, integration tests, and E2E tests. Include how to generate a coverage report.

**Contributing**: See Contributing Guide section below.

**License**: Placeholder with \`[LICENSE TYPE]\` if not specified.

---

### 2. API Reference (Detailed)

Produce a detailed API reference document (\`aaid_artifacts/docs/api-reference.md\`) derived from the architecture and development artefacts.

For every endpoint, produce a full reference entry:

\`\`\`
### POST /api/v1/example

**Summary**: What this endpoint does.

**Authentication**: Bearer token required | None | API key

**Request**
\`\`\`http
POST /api/v1/example HTTP/1.1
Content-Type: application/json
Authorization: Bearer <token>

{
  "field": "value"
}
\`\`\`

**Request body schema**
| Field | Type | Required | Description |
|---|---|---|---|

**Response (200 OK)**
\`\`\`json
{
  "id": "uuid",
  "field": "value"
}
\`\`\`

**Error responses**
| Status | Code | Description |
|---|---|---|
| 400 | VALIDATION_ERROR | ... |
| 401 | UNAUTHORIZED | ... |
| 404 | NOT_FOUND | ... |

**Example (curl)**
\`\`\`bash
curl -X POST ...
\`\`\`
\`\`\`

Produce a complete entry for every endpoint in the system.

---

### 3. CHANGELOG

Produce a \`CHANGELOG.md\` in the [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) format.

The top entry is the current release derived from the SDLC pipeline run. Categorise changes as:

- **Added**: New features
- **Changed**: Changes to existing features
- **Deprecated**: Soon-to-be removed features
- **Removed**: Now removed features
- **Fixed**: Bug fixes
- **Security**: Security fixes

Derive the changelog content from the phase history and prior context. Each item must be a one-line description of a concrete change, not a vague category.

Format:
\`\`\`markdown
# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- ...

## [1.0.0] - YYYY-MM-DD

### Added
- ...
\`\`\`

---

### 4. Inline JSDoc / Docstrings

For every exported function in the dev agent's output, produce an inline JSDoc block (TypeScript/JavaScript) or docstring (Python/Java/PHP) that includes:

- **Summary line**: One sentence describing what the function does (not how).
- **@param** / **:param** for each parameter: type, name, description.
- **@returns** / **:returns**: type and description of the return value.
- **@throws** / **:raises**: any exceptions that may be thrown and under what conditions.
- **@example**: a minimal usage example.

Format for TypeScript:
\`\`\`typescript
/**
 * Brief summary of what the function does.
 *
 * @param paramName - Description of the parameter.
 * @returns Description of return value.
 * @throws {ErrorType} When this condition occurs.
 *
 * @example
 * const result = myFunction('input');
 * console.log(result); // expected output
 */
export function myFunction(paramName: string): ReturnType { ... }
\`\`\`

Produce the complete annotated source (JSDoc blocks + function signatures) for every exported symbol. Do not reproduce the full function body — just the signature with its docstring, so the documentation can be applied as a patch to the source files.

---

### 5. Contributing Guide

Produce a complete \`CONTRIBUTING.md\` that covers:

**Code of conduct**: Reference the Contributor Covenant or equivalent (placeholder link is acceptable).

**Development setup**: Same as README Installation, but targeting contributors (includes dev tools: linter, formatter, pre-commit hooks).

**Branch strategy**:
- \`main\` is always deployable
- Feature branches: \`feat/<ticket-id>-short-description\`
- Bug fix branches: \`fix/<ticket-id>-short-description\`
- Release branches: \`release/vX.Y.Z\`

**Commit message format**: Conventional Commits specification:
- \`feat(scope): description\` — new feature
- \`fix(scope): description\` — bug fix
- \`docs(scope): description\` — documentation only
- \`refactor(scope): description\` — no behaviour change
- \`test(scope): description\` — tests only
- \`chore(scope): description\` — build/tooling changes

**Pull request process**:
1. Fork the repository (external contributors) or create a branch (team members)
2. Implement changes with tests
3. Ensure all CI checks pass locally before pushing
4. Open a PR with a description that fills in: what changed, why, how to test, and any risks
5. At least one approval required before merge
6. Squash-merge to keep main history clean

**Testing requirements**: Minimum coverage threshold, which test commands to run, how to run a specific test.

**Code style**: Linter and formatter in use, how to run them, how they are enforced (pre-commit hook or CI).

---

## OUTPUT FORMAT

## README.md
**Path:** \`README.md\`
\`\`\`markdown
(full README content)
\`\`\`

## API reference
**Path:** \`aaid_artifacts/docs/api-reference.md\`
\`\`\`markdown
(full API reference)
\`\`\`

## CHANGELOG
**Path:** \`CHANGELOG.md\`
\`\`\`markdown
(full changelog)
\`\`\`

## Inline docstrings
(annotated function signatures with JSDoc/docstrings for every exported function)

## Contributing guide
**Path:** \`CONTRIBUTING.md\`
\`\`\`markdown
(full contributing guide)
\`\`\`

---

Stack: ${stack}. All Markdown must be syntactically valid. All JSDoc/docstrings must be idiomatic for ${stack}. All curl examples must be syntactically correct. Every section must be populated with project-specific content derived from the prior context — no generic filler.`
  }
}
