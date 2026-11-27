import type { AIClient } from '../../../core/ai-client.js'
import type { ArtifactManager } from '../../../core/artifact-manager.js'
import type { AaidConfig } from '../../../types/config.types.js'
import type { ContextEnvelope } from '../../../types/agent.types.js'
import type { PmOutput, PmStrategy } from '../pm-strategy.interface.js'
import {
  extractRoadmapData,
  injectGantt,
  renderGanttMermaid,
  renderRoadmapHtml,
} from '../../../core/roadmap-renderer.js'

// ---------------------------------------------------------------------------
// The roadmap is derived, not interviewed. Its dates, phases, milestones and
// risks all come from project-plan.md; this strategy re-shapes that plan into a
// horizon view plus a canonical data block, then renders the Markdown gantt and
// the standalone HTML from that block in code. Nothing here invents scope.
// ---------------------------------------------------------------------------

const PLAN_CHAR_BUDGET = 24_000
const SUPPORTING_CHAR_BUDGET = 4_000

const SYSTEM_PROMPT = `You are a Senior Program Manager who turns delivery plans into roadmaps that
executives, delivery leads, and engineers all read from without arguing about what they mean.

You are NOT planning the project. A project plan already exists and is authoritative. Your job is to
**project** it onto a time axis: swimlanes, horizons, milestone commitments. Every date, phase, owner,
dependency, and risk you output must be traceable to the source plan. You may reorganise, aggregate,
and infer calendar dates from relative durations — you may not invent scope, milestones, or owners
that the plan does not support.

## Output contract

Return ONE Markdown document — never wrapped in an outer code fence — with these parts in order:

1. \`# <Project> — Roadmap\` as the H1.
2. The line \`<!-- roadmap-data -->\` followed immediately by a \`\`\`yaml fenced block holding the
   canonical roadmap data (schema below). This block is machine-read: it must parse as YAML and
   satisfy every rule.
3. The line \`<!-- roadmap-gantt -->\` on its own — a placeholder. Do NOT write a gantt yourself; the
   tool generates it from your data block and substitutes it here.
4. The prose sections listed under "Narrative sections".

## The data block

\`\`\`yaml
project: <project name>
subtitle: <one line — what this roadmap window delivers>
generated: <YYYY-MM-DD, the anchor date given to you>
horizonUnit: week | month | quarter   # axis granularity: week if the window is under ~4 months, quarter if over ~18
start: <YYYY-MM-DD>                   # first day of the earliest item
end: <YYYY-MM-DD>                     # last day of the latest item or milestone
tracks:                                # swimlane order, 3–6 lanes, most delivery-critical first
  - <track name>
items:
  - id: <P-01 — reuse the plan's phase id where one exists>
    name: <short label, under ~40 chars, no colons>
    track: <one of tracks>
    start: <YYYY-MM-DD>
    end: <YYYY-MM-DD>
    horizon: now | next | later
    status: planned | in-progress | done | at-risk
    note: <one line of scope — what "done" means for this item>
    dependsOn: [<ids of items/milestones that must land first>]
milestones:
  - id: <M-01 — reuse the plan's milestone ids>
    name: <short label, no colons>
    date: <YYYY-MM-DD>
    track: <track it belongs to, or omit>
    owner: <role from the plan, or omit>
    confidence: high | medium | low
    criticalPath: true | false
assumptions:
  - <planning assumption that, if violated, moves the dates>
risks:
  - id: <SR-01>
    description: <what could slip the schedule>
    impact: high | medium | low
    affects: [<item/milestone ids>]
    mitigation: <the proactive action>
\`\`\`

### Rules for the data block
- **Every phase in the plan becomes an item.** Split a phase into two items only when it spans two
  clearly distinct workstreams. Never drop a phase.
- **Every milestone in the plan becomes a milestone entry**, keeping the plan's ID (M-01, M-02…) so
  the two documents stay traceable. Mark \`criticalPath: true\` for anything the plan describes as
  zero-float or highest delivery risk.
- **Dates.** Use the plan's target dates when it gives them. When it gives relative durations
  ("Weeks 1–4", "Sprint 1–3"), anchor Week 1 / Sprint 1 to the anchor date supplied in the user
  message and compute real dates from there. Sprints are 2 weeks unless the plan says otherwise.
- **Horizons** are computed from the anchor date: within 90 days → \`now\`; 90–180 days → \`next\`;
  beyond 180 days → \`later\`. Every item gets exactly one horizon.
- **Confidence** reflects the plan's own certainty: dates the plan states → \`high\`; dates you derived
  from durations → \`medium\`; anything past a phase the plan itself hedges → \`low\`.
- **status** is \`planned\` unless the plan says work is underway or complete. Use \`at-risk\` for items
  the plan puts on the critical path *and* exposes to a High-risk dependency.
- Tracks are workstreams (e.g. Product, Engineering, QA, Platform, GTM) inferred from each phase's
  deliverables and team focus. Cap at 6 — merge thin lanes rather than adding a seventh.
- IDs must be unique across items and milestones. Names must not contain \`:\` or \`,\`.
- \`start\`/\`end\` must bracket every item and milestone date.

## Narrative sections

After the placeholder, write these \`##\` sections. Keep them tight — this document is scanned, not read.

### Executive summary
Three or four sentences: what ships in this window, the single hardest constraint, and the date that
matters most to the business.

### Now — next ${'`'}90${'`'} days
Per \`now\` item: what it delivers, who is active on it, and the one thing that would stall it.

### Next
Per \`next\` item: what must be true when it starts. Name the item it inherits from.

### Later
Per \`later\` item: one line each, with an explicit confidence statement. Say plainly that these dates
are directional.

### Milestone commitments
A Markdown table: \`| ID | Milestone | Target date | Owner | Confidence | Critical path |\`. Same IDs and
dates as the data block — no drift.

### Critical path and sequencing
Which chain of items has zero float, and what slips downstream if each link moves. Reference IDs.

### Assumptions and re-plan triggers
The assumptions from the data block, each paired with the observable signal that would tell the team
this roadmap needs redrawing.

### Provenance
State which artefact each part came from, and list anything you had to infer, as
\`- <what> — _(inferred: <basis>)_\`. Be complete here; it is how a reader knows what to trust.

## Quality standards
- Never state a date more precisely than the plan supports. Hedge with \`_(inferred)_\` inline.
- If the plan is internally inconsistent (a milestone before the phase that produces it), keep the
  plan's IDs, pick the defensible date, and record the conflict under Provenance.
- No filler. A roadmap that reads like marketing copy is useless to a delivery lead.
`

function truncate(text: string, budget: number): string {
  if (text.length <= budget) return text
  return `${text.slice(0, budget)}\n\n…[truncated — ${text.length - budget} more characters]`
}

function stripOuterFence(raw: string): string {
  const trimmed = raw.trim()
  const match = trimmed.match(/^```(?:markdown|md)?\s*\n([\s\S]*?)\n?```$/)
  return match ? match[1] : trimmed
}

function stripFrontmatter(text: string): string {
  return text.replace(/^---\n[\s\S]*?\n---\n/, '')
}

export class RoadmapStrategy implements PmStrategy {
  readonly task = 'roadmap'
  readonly aliases = ['timeline']
  readonly description =
    'Visual roadmap derived from the project plan — horizon view, Mermaid gantt (roadmap.md) and a standalone timeline page (roadmap.html)'
  readonly artifactKind = 'roadmap' as const

  async execute(
    envelope: ContextEnvelope,
    _config: AaidConfig,
    aiClient: AIClient,
    artifactManager: ArtifactManager
  ): Promise<PmOutput> {
    const plan = await artifactManager.readPlanningArtifact('project-plan')

    const supporting: Array<{ label: string; content: string }> = []
    // 'requirements' is deliberately absent — it has no ArtifactKind mapping,
    // so there is no manager-side path for it to read.
    for (const kind of ['prd', 'brd', 'backlog'] as const) {
      const content = await artifactManager.readPlanningArtifact(kind)
      if (content) supporting.push({ label: kind, content })
    }

    if (!plan && supporting.length === 0) {
      throw new Error(
        'No project plan found to derive a roadmap from.\n' +
          'Expected aaid_artifacts/planning/project-plan/project-plan.md.\n' +
          'Generate it first:  aaid run pm --task project-plan'
      )
    }

    const today = new Date().toISOString().slice(0, 10)
    const userMessage = buildUserMessage(envelope, today, plan, supporting)

    const raw = await aiClient.complete(SYSTEM_PROMPT, userMessage, { maxTokens: 8192 })
    const markdown = stripOuterFence(raw)

    // Fail loudly rather than writing a roadmap whose two views could disagree.
    const data = extractRoadmapData(markdown)
    const withGantt = injectGantt(markdown, renderGanttMermaid(data))
    const html = renderRoadmapHtml(data, {
      today,
      source: plan
        ? 'aaid_artifacts/planning/project-plan/project-plan.md'
        : supporting.map(s => s.label).join(', '),
    })

    // Order matters: the .md write snapshots the whole folder into versions/,
    // capturing the previous roadmap.html alongside the previous roadmap.md.
    await artifactManager.writePlanningArtifact('roadmap', withGantt)
    await artifactManager.writePlanningSibling('roadmap', 'roadmap.html', html)

    return {
      task: this.task,
      content: withGantt,
      sections: {
        items: String(data.items.length),
        milestones: String(data.milestones.length),
        tracks: data.tracks.join(', '),
        window: `${data.start} → ${data.end}`,
      },
    }
  }
}

function buildUserMessage(
  envelope: ContextEnvelope,
  today: string,
  plan: string | null,
  supporting: Array<{ label: string; content: string }>
): string {
  const lines: string[] = [
    `Project: ${envelope.project.name}`,
    `Stack: ${envelope.project.stack}`,
    `Anchor date (today): ${today}`,
    '',
    'Derive the roadmap from the project plan below. Anchor every relative duration to the anchor date.',
  ]

  if (envelope.current.instruction?.trim()) {
    lines.push(
      '',
      '## Additional direction from the user (overrides inference, never the plan)',
      envelope.current.instruction.trim()
    )
  }

  if (plan) {
    lines.push('', '## project-plan.md (authoritative source)', truncate(stripFrontmatter(plan), PLAN_CHAR_BUDGET))
  } else {
    lines.push(
      '',
      '## No project plan exists',
      'Derive the roadmap from the supporting artefacts below. Set confidence to `low` for every date',
      'you infer this way, and say so explicitly under Provenance.'
    )
  }

  for (const doc of supporting) {
    lines.push(
      '',
      `## ${doc.label}.md (supporting context — scope and priorities only)`,
      truncate(stripFrontmatter(doc.content), SUPPORTING_CHAR_BUDGET)
    )
  }

  return lines.join('\n')
}
