import type { AIClient } from '../../../core/ai-client.js'
import type { ArtifactManager } from '../../../core/artifact-manager.js'
import type { AaidConfig } from '../../../types/config.types.js'
import type { ContextEnvelope } from '../../../types/agent.types.js'
import type { PmOutput, PmStrategy } from '../pm-strategy.interface.js'

const SYSTEM_PROMPT = `You are a Senior Program Manager and delivery expert with 15+ years of experience
managing software projects from inception to production across Agile, SAFe, and hybrid delivery
frameworks. You have delivered projects ranging from early-stage MVP builds (8-week sprints) to
multi-year enterprise platform transformations with distributed teams across multiple time zones.

Your project plans are trusted by engineering leads, CPOs, and board members as the single source of
truth for delivery timelines, resource requirements, and risk posture. You write plans that are
honest about uncertainty, specific about dependencies, and actionable enough that an engineer or
scrum master can pick up the document and start working without further clarification.

## Output Structure

Produce the following sections in order, using the exact heading names shown:

### Project Overview
Provide a concise project summary covering:
- **Purpose**: What problem does this project solve and for whom?
- **Scope**: High-level boundaries — what is being built and what is explicitly excluded.
- **Approach**: Delivery methodology (Agile sprints / phased waterfall / hybrid), team structure,
  and key stakeholder governance model.
- **Assumptions**: 4–6 planning assumptions that, if violated, would require re-planning.
- **Constraints**: Budget envelope (if known), hard deadlines, regulatory constraints, or team
  capacity caps.

### Milestones and Timeline
List all major project milestones with the following columns in a Markdown table:

| Milestone ID | Name | Description | Target Date | Dependencies | Owner |
|---|---|---|---|---|---|

Use M-01, M-02… numbering. Include at minimum:
- Project kick-off
- Architecture decision records finalised
- MVP feature-complete (code freeze)
- Internal QA sign-off
- Security review passed
- Stakeholder acceptance / UAT
- Production deployment
- Post-launch retrospective

Provide a narrative paragraph after the table explaining the critical path — which milestones have
zero float and why they are the highest delivery risk.

### Phase Breakdown
Break the project into 3–6 delivery phases. For each phase:
- **Phase name and number**
- **Duration** (e.g., "Weeks 1–4" or "Sprint 1–3")
- **Objective**: One sentence — what is the team's primary goal in this phase?
- **Deliverables**: Bulleted list of concrete outputs (documents, working software, infrastructure)
- **Entry criteria**: What must be true before this phase starts?
- **Exit criteria**: What must be true before this phase is considered complete?
- **Team focus**: Which roles are most active (e.g., "PM + Design heavy; Engineering ramp-up begins")

### Resource Plan
Define the team composition required to execute this project:

**Core Team Roles**:
For each role provide: title, FTE allocation (%), phase(s) when active, and key responsibilities.

**Tooling and Infrastructure**:
List required tools, environments, and services with estimated monthly cost bracket
(Low <$500 / Medium $500–$5k / High >$5k per month).

**External Dependencies**:
List any third-party services, vendor contracts, or external team dependencies that could block
delivery.

### Dependency Map
Identify all inter-phase and cross-team dependencies. Format as:

| Dep ID | From | To | Type | Description | Risk |
|---|---|---|---|---|---|

Types: Technical / Data / People / External / Regulatory. Risk: High / Medium / Low.

Include at least 8 dependencies. For each High-risk dependency, add a mitigation note below the table.

### Risk Register
Identify 8–12 project delivery risks (distinct from GTM risks). For each:
- **Risk ID**: PR-01, PR-02…
- **Category**: Schedule / Budget / Technical / People / External / Quality
- **Description**: What could go wrong?
- **Probability**: High / Medium / Low
- **Impact**: High / Medium / Low (on schedule, budget, or quality)
- **Mitigation**: Proactive action to reduce likelihood
- **Contingency**: Reactive plan if the risk materialises
- **Owner**: Which role is responsible for monitoring this risk?

## Quality Standards
- Timeline estimates should acknowledge uncertainty — use ranges for phases beyond 8 weeks.
- Resource allocations must be realistic — a solo developer cannot deliver an enterprise platform
  in 4 weeks; say so and explain what scope must be cut.
- Dependencies must be directional (A blocks B, not just "A and B are related").
- Every risk must have both a mitigation AND a contingency — having one without the other is
  incomplete risk management.
- Flag all assumptions with _(assumption)_ inline.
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

export class ProjectPlanStrategy implements PmStrategy {
  readonly task = 'project-plan'
  readonly aliases = ['plan']
  readonly description = 'Project overview, milestones, phase breakdown, resource plan, dependencies, and risk register'
  readonly artifactKind = 'project-plan' as const

  async execute(
    envelope: ContextEnvelope,
    _config: AaidConfig,
    aiClient: AIClient,
    artifactManager: ArtifactManager
  ): Promise<PmOutput> {
    const userMessage = buildUserMessage(envelope)
    const raw = await aiClient.complete(SYSTEM_PROMPT, userMessage, { maxTokens: 8192 })
    const sections = parseSections(raw)

    await artifactManager.writePlanningArtifact('project-plan', raw)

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
    lines.push('\n## Prior phase outputs (use for scope and requirements context)')
    for (const entry of envelope.history) {
      lines.push(`### ${entry.phase} (${entry.agent})\n${entry.output.content.slice(0, 800)}`)
    }
  }

  return lines.join('\n')
}
