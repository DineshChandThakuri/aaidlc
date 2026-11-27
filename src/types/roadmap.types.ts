import { z } from 'zod'

// ---------------------------------------------------------------------------
// Roadmap data model.
//
// The roadmap is a *derived* artifact: its numbers come from the project plan,
// never from a fresh interview. To keep it re-renderable without another model
// call, roadmap.md carries a canonical `roadmap-data` YAML block that validates
// against this schema. Both the Mermaid gantt in the Markdown and the whole of
// roadmap.html are generated from that block, so the two views can never drift.
// ---------------------------------------------------------------------------

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'expected an ISO date in YYYY-MM-DD form')

export const RoadmapItemSchema = z.object({
  /** Traceability id — reuse the plan's phase id (P-01) where one exists. */
  id: z.string().min(1),
  name: z.string().min(1),
  /** Swimlane label, e.g. "Engineering". Free text; deduplicated into `tracks`. */
  track: z.string().min(1),
  start: isoDate,
  end: isoDate,
  horizon: z.enum(['now', 'next', 'later']),
  status: z.enum(['planned', 'in-progress', 'done', 'at-risk']).default('planned'),
  /** One line of scope/intent shown on the horizon card. */
  note: z.string().optional(),
  /** Ids of items or milestones this cannot start without. */
  dependsOn: z.array(z.string()).default([]),
})

export const RoadmapMilestoneSchema = z.object({
  /** Reuse the plan's milestone id (M-01) so the roadmap stays traceable. */
  id: z.string().min(1),
  name: z.string().min(1),
  date: isoDate,
  track: z.string().optional(),
  owner: z.string().optional(),
  /** How firm the date is — drives the dashed/solid marker in the HTML. */
  confidence: z.enum(['high', 'medium', 'low']).default('medium'),
  /** True when the plan calls this out as zero-float / critical path. */
  criticalPath: z.boolean().default(false),
})

export const RoadmapRiskSchema = z.object({
  id: z.string().min(1),
  description: z.string().min(1),
  impact: z.enum(['high', 'medium', 'low']).default('medium'),
  /** Which items or milestones slip if this fires. */
  affects: z.array(z.string()).default([]),
  mitigation: z.string().optional(),
})

export const RoadmapDataSchema = z.object({
  project: z.string().min(1),
  /** Optional one-line framing shown under the title. */
  subtitle: z.string().optional(),
  /** Anchor date the horizons were computed from. */
  generated: isoDate.optional(),
  /** Tick granularity of the timeline axis. */
  horizonUnit: z.enum(['week', 'month', 'quarter']).default('month'),
  start: isoDate,
  end: isoDate,
  /** Lane order. Derived from `items` when omitted. */
  tracks: z.array(z.string()).default([]),
  items: z.array(RoadmapItemSchema).min(1, 'a roadmap needs at least one item'),
  milestones: z.array(RoadmapMilestoneSchema).default([]),
  /** Planning assumptions that would force a re-plan if violated. */
  assumptions: z.array(z.string()).default([]),
  risks: z.array(RoadmapRiskSchema).default([]),
})

export type RoadmapItem = z.infer<typeof RoadmapItemSchema>
export type RoadmapMilestone = z.infer<typeof RoadmapMilestoneSchema>
export type RoadmapRisk = z.infer<typeof RoadmapRiskSchema>
export type RoadmapData = z.infer<typeof RoadmapDataSchema>

export type RoadmapHorizon = RoadmapItem['horizon']

export const HORIZON_LABELS: Record<RoadmapHorizon, string> = {
  now: 'Now',
  next: 'Next',
  later: 'Later',
}
