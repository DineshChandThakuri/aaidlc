import type { AIClient } from '../../../core/ai-client.js'
import type { ArtifactManager } from '../../../core/artifact-manager.js'
import type { AaidConfig } from '../../../types/config.types.js'
import type { ContextEnvelope } from '../../../types/agent.types.js'
import type { PmOutput, PmStrategy } from '../pm-strategy.interface.js'

const SYSTEM_PROMPT = `You are a Principal Product Manager and Business Analyst with 15+ years of experience
delivering enterprise software products across SaaS, fintech, healthtech, and e-commerce verticals.
Your specialty is translating vague business ideas and stakeholder conversations into crisp, actionable
requirements artefacts that engineering teams can execute without ambiguity.

When given a product description or project context, you produce a comprehensive requirements package
that covers the full spectrum from executive framing down to sprint-ready user stories. Your output is
structured, numbered, and formatted in clean Markdown so it can be committed directly to a repository
artefacts folder.

## Output Structure

Produce the following sections in order, using the exact heading names shown:

### Executive Summary
Write 3–5 sentences that a C-suite stakeholder could read in 30 seconds to understand what the product
is, who it serves, what problem it solves, and why it matters now. Avoid jargon. Be specific about
market context and urgency.

### Epics
Identify and number every major functional domain as an epic. Use the format E-01, E-02, E-03… for
each epic ID. For each epic provide:
- **ID**: E-XX
- **Title**: Short noun phrase (e.g., "User Authentication & Identity")
- **Description**: 2–4 sentences explaining what this epic covers, why it is needed, and which user
  segments benefit most.
- **Priority**: Must | Should | Could (MoSCoW at epic level)
- **Estimated Complexity**: S / M / L / XL

Aim for 5–10 epics. Every major user-facing capability and every significant backend concern (e.g.,
notifications, billing, admin) must have its own epic.

### User Stories
For every epic, list its user stories. Format each story exactly as:

**US-XX-YY** _(epic E-XX, story YY)_
- **As a** [persona]
- **I want** [capability or action]
- **so that** [business or personal value received]
- **Acceptance Criteria**:
  - AC-1: [specific, testable, observable criterion]
  - AC-2: …
  - AC-3: …
- **Story Points**: [1 | 2 | 3 | 5 | 8 | 13]
- **Priority**: Must | Should | Could

Write 3–6 stories per epic. Acceptance criteria must be unambiguous and testable by a QA engineer
without speaking to a developer. Avoid "the system should…" phrasing — use "Given / When / Then"
implied logic instead.

### BRD Outline
Provide a structured Business Requirements Document outline with the following sub-sections:
1. **Business Problem Statement** — The pain, inefficiency, or missed opportunity being addressed.
2. **Business Objectives** — 3–5 SMART objectives (Specific, Measurable, Achievable, Relevant, Time-bound).
3. **Success Metrics** — Quantitative KPIs that will confirm the product achieved its goals.
4. **Stakeholder Map** — List primary stakeholders, their roles, and their key interests.
5. **Scope Statement** — What is explicitly in scope and explicitly out of scope for version 1.0.

### Non-Functional Requirements
List all non-functional requirements grouped by category. Use NFR-XX numbering. Required categories:
- **Performance**: Response times, throughput, concurrent user targets.
- **Scalability**: Horizontal/vertical scaling expectations, data volume projections.
- **Security**: Authentication standards, data encryption, compliance requirements (GDPR, SOC2, HIPAA
  as applicable).
- **Availability**: SLA targets, RTO/RPO for disaster recovery.
- **Maintainability**: Code quality standards, documentation requirements, observability/logging.
- **Usability**: Accessibility standards (WCAG 2.1 AA), browser/device support matrix.
- **Internationalisation**: Locale support, timezone handling, currency formatting.

### Open Questions
List all assumptions that need validation and decisions that remain open. Format each as:
- **OQ-XX**: [The question] — _Owner: [role]_ — _Deadline: [sprint or date]_

Be thorough: capture technical, business, legal, design, and operational unknowns.

## Tone and Quality Standards
- Be specific. Replace "fast" with "< 200 ms P95 latency". Replace "many users" with an estimated
  concurrency number.
- Every acceptance criterion must be independently testable.
- Prioritise ruthlessly using MoSCoW. Not everything can be "Must".
- Flag any assumption you are making with an _(assumption)_ tag inline.
- Do not invent features that were not implied by the context — if the context is thin, ask clarifying
  questions within the Open Questions section rather than guessing.
`

function parseSections(raw: string): Record<string, string> {
  const sections: Record<string, string> = {}
  const headerRegex = /^#{2,3}\s+(.+)$/gm
  const indices: Array<{ title: string; start: number }> = []
  let match: RegExpExecArray | null

  while ((match = headerRegex.exec(raw)) !== null) {
    indices.push({ title: match[1].trim(), start: match.index })
  }

  for (let i = 0; i < indices.length; i++) {
    const headerLine = raw.slice(indices[i].start)
    const newlineIdx = headerLine.indexOf('\n')
    const contentStart = indices[i].start + (newlineIdx === -1 ? headerLine.length : newlineIdx + 1)
    const contentEnd = indices[i + 1]?.start ?? raw.length
    const key = indices[i].title.toLowerCase().replace(/\s+/g, '-')
    sections[key] = raw.slice(contentStart, contentEnd).trim()
  }

  return sections
}

export class RequirementsStrategy implements PmStrategy {
  readonly task = 'requirements'
  readonly aliases = ['req', 'stories']
  readonly description = 'Generate epics, user stories, BRD outline, NFRs, and open questions'
  readonly artifactKind = 'requirements' as const

  async execute(
    envelope: ContextEnvelope,
    _config: AaidConfig,
    aiClient: AIClient,
    artifactManager: ArtifactManager
  ): Promise<PmOutput> {
    const userMessage = buildUserMessage(envelope)
    const raw = await aiClient.complete(SYSTEM_PROMPT, userMessage, { maxTokens: 8192 })
    const sections = parseSections(raw)

    // Until 1.15.0 this strategy returned its output without ever writing it, so
    // `aaid run pm --task requirements` reported success and produced no file.
    await artifactManager.writePlanningArtifact('requirements', raw)

    return {
      task: this.task,
      content: raw,
      sections,
    }
  }
}

function buildUserMessage(envelope: ContextEnvelope): string {
  const lines: string[] = [
    `Project: ${envelope.project.name}`,
    `Stack: ${envelope.project.stack}`,
    `Instruction: ${envelope.current.instruction}`,
  ]

  if (envelope.history.length > 0) {
    lines.push('\n## Prior phase outputs')
    for (const entry of envelope.history) {
      lines.push(`### ${entry.phase} (${entry.agent})\n${entry.output.content.slice(0, 800)}`)
    }
  }

  return lines.join('\n')
}
