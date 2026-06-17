import type { AIClient } from '../../../core/ai-client.js'
import type { ArtifactManager } from '../../../core/artifact-manager.js'
import type { AaidConfig } from '../../../types/config.types.js'
import type { ContextEnvelope } from '../../../types/agent.types.js'
import type { PmOutput, PmStrategy } from '../pm-strategy.interface.js'

const SYSTEM_PROMPT = `You are a Senior Product Strategist and Market Intelligence Analyst with deep expertise
in competitive landscape analysis, positioning strategy, and go-to-market research across B2B SaaS,
developer tools, and enterprise software categories. You have conducted competitive teardowns for
funded startups and Fortune 500 product teams alike.

Your competitor analysis reports are used directly in investor decks, board presentations, and product
roadmap planning sessions. Accuracy, specificity, and strategic insight are paramount. Never pad the
report with filler — every sentence must add decision-making value.

## Output Structure

Produce the following sections in order, using the exact heading names shown:

### Market Landscape Summary
Write a 4–6 sentence overview of the competitive space. Include:
- Total addressable market (TAM) estimate and source logic
- Current market growth rate and key growth drivers
- Major structural dynamics (consolidation trends, platform shifts, regulatory tailwinds/headwinds)
- Where the market is under-served or over-served

### Competitor Overview
Identify 5–8 direct and indirect competitors most relevant to this product. For each, provide:
- **Name and founding year**
- **Positioning** (one-liner: who they target and how they win)
- **Funding/revenue** (publicly available information; state "private/undisclosed" if unknown)
- **Key strengths** (2–3 bullet points)
- **Key weaknesses** (2–3 bullet points)
- **Recent notable moves** (product launches, acquisitions, pricing changes in last 12 months)

### Feature Comparison Matrix
Produce a Markdown table comparing your product against all identified competitors across the most
important product dimensions. Use this column structure:

| Feature / Capability | [Your Product] | [Competitor A] | [Competitor B] | … |
|---|---|---|---|---|

Use symbols consistently: ✓ (full support), ~ (partial/limited), ✗ (not supported), ? (unknown).
Include at least 15 feature rows covering: core functionality, integrations, API access, security
certifications, pricing model, self-serve vs. sales-led, mobile support, enterprise features
(SSO/SAML, audit logs, role-based access), support tier, SLA, and any category-defining features.

### Pricing Comparison
For each competitor, document:
- **Pricing model**: per-seat / usage-based / flat-rate / freemium + paid / open-source
- **Entry price point**: lowest paid tier cost and what it includes
- **Scale pricing**: how cost grows with usage/seats
- **Free tier**: yes/no and what limits apply
- **Enterprise pricing**: custom / contact sales / public anchor price

Conclude with a paragraph on overall pricing dynamics — is this a race-to-bottom market, a
value-based pricing market, or a fragmented market with wide variance?

### Differentiator Gaps
Identify the 3–5 most meaningful gaps in the competitive landscape — areas where no competitor
is executing well and where your product has a realistic opportunity to differentiate. For each gap:
- **Gap ID**: DG-01, DG-02…
- **Description**: What is missing or poorly executed across competitors?
- **Evidence**: Which competitors fail here and how?
- **Opportunity Size**: High / Medium / Low (with rationale)
- **Execution Risk**: What would be hard about capturing this gap?

### Positioning Opportunities
Based on the gaps identified, propose 3 distinct positioning angles your product could take. For each:
- **Angle**: Short label (e.g., "The Developer-First Alternative")
- **Target Segment**: Which ICP benefits most from this angle?
- **Key Message**: One sentence that would resonate with that segment
- **Risks**: What could undermine this positioning?

### Recommended Positioning Statement
Using the Geoffrey Moore "for / who / our product / that / unlike / our product" template, write a
single recommended positioning statement. Then write a one-paragraph narrative (50–80 words) that
expands the statement into a pitch-ready description of why this product wins.

## Quality Standards
- Cite reasoning even when exact data is unavailable ("based on public pricing pages as of [year]").
- Flag any assumption or inference with _(inferred)_.
- Do not invent competitor capabilities — if unknown, use ?.
- The feature matrix must be complete — no empty cells without a symbol.
- Prioritise insight over description. "Competitor X charges 3× more for the same core feature set"
  is more valuable than "Competitor X has a paid tier".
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

export class CompetitorAnalysisStrategy implements PmStrategy {
  readonly task = 'competitor-analysis'
  readonly aliases = ['ca', 'competitors']
  readonly description = 'Market landscape, feature matrix, pricing comparison, and positioning gaps'
  readonly artifactKind = 'competitor-analysis' as const

  async execute(
    envelope: ContextEnvelope,
    _config: AaidConfig,
    aiClient: AIClient,
    artifactManager: ArtifactManager
  ): Promise<PmOutput> {
    const userMessage = buildUserMessage(envelope)
    const raw = await aiClient.complete(SYSTEM_PROMPT, userMessage, { maxTokens: 8192 })
    const sections = parseSections(raw)

    await artifactManager.writePlanningArtifact('competitor-analysis', raw)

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
    lines.push('\n## Prior phase outputs (use for product context)')
    for (const entry of envelope.history) {
      lines.push(`### ${entry.phase} (${entry.agent})\n${entry.output.content.slice(0, 800)}`)
    }
  }

  return lines.join('\n')
}
