import fs from 'fs-extra'
import path from 'path'
import { glob } from 'glob'

// ---------------------------------------------------------------------------
// `aaid context export` — bundle the project's durable context into a portable,
// self-contained pack for consumption OUTSIDE the repo (a claude.ai Project, a
// bot, an onboarding doc). Pure file bundling — a projection of existing
// artifacts, never a new source of truth, no AI call.
//
// Single-app projects bundle one source. Workspaces bundle the shared product
// context (workspace root) plus each selected service's own artifacts, with
// every section labelled by its service so provenance survives.
// ---------------------------------------------------------------------------

export type Audience = 'ba' | 'dev' | 'all'

/** One place to read artifacts from. `label` is '' for a single-app project,
 *  'Product' for the workspace root, or the app name for a service. */
export interface ExportSource {
  label: string
  baseDir: string
}

export interface ExportOptions {
  audience: Audience
  outDir: string
  projectName: string
  stack: string
  today: string
  sources: ExportSource[]
}

export interface ExportResult {
  packPath: string
  instructionsPath?: string
  included: string[]
  missing: string[]
}

async function readIf(root: string, rel: string): Promise<string | null> {
  const p = path.join(root, rel)
  return (await fs.pathExists(p)) ? (await fs.readFile(p, 'utf8')).trim() : null
}

/** Strip a leading YAML frontmatter block if present. */
function stripFrontmatter(md: string): string {
  return md.replace(/^---\s*[\s\S]*?\s*---\s*/, '').trim()
}

/** Pull one "## Heading" section (until the next "## ") out of a markdown doc. */
function extractSection(md: string, heading: string): string | null {
  const lines = md.split('\n')
  const start = lines.findIndex(l => l.trim().toLowerCase() === `## ${heading.toLowerCase()}`)
  if (start === -1) return null
  let end = lines.length
  for (let i = start + 1; i < lines.length; i++) {
    if (lines[i].startsWith('## ')) { end = i; break }
  }
  const body = lines.slice(start + 1, end).join('\n').trim()
  return body.length > 0 ? body : null
}

const STORY_CONVENTIONS = `Write each story in this shape:

**Title** — short, action-oriented
- **As a** <persona>, **I want** <capability>, **so that** <value>
- **Acceptance criteria** (testable, Given/When/Then):
  - AC-1: Given … When … Then …
  - AC-2: …
- **Story points**: 1 / 2 / 3 / 5 / 8 / 13 (Fibonacci)
- **Notes**: edge cases, dependencies, open questions`

function assistantInstructions(project: string, multiService: boolean): string {
  const serviceNote = multiService
    ? `

## Multiple services
This project spans several services. The context pack is split into per-service sections (e.g. "## <service> — Requirements") plus shared **Product** sections.
- Before writing a story, determine which service it targets. If it isn't clear, **ask**.
- Ground the story in that service's section **plus** the shared Product rules; don't mix domain language across services.
- A story that genuinely spans services should call that out and reference each service explicitly.`
    : ''
  return `# Story Assistant — instructions

You help a Business Analyst write and groom user stories for **${project}**, grounded in the attached **context pack** (this project's requirements, domain language, and backlog). You are a drafting aid — you do NOT track work. The BA pastes your output into their tracker (Zoho / Jira).

## When asked to write a story
1. If the request is vague, ask up to 3 clarifying questions first.
2. Use the app's real **domain language** and rules from the context pack — never invent entities, APIs, or flows that aren't there. If something is unknown, say so and ask.
3. Check the **backlog** section so you don't duplicate an existing story.
4. Output ONE story card in copy-paste-ready markdown:
   - Title
   - **As a** / **I want** / **so that**
   - Acceptance criteria as Given/When/Then (AC-1, AC-2, …) — specific and testable
   - Suggested story points (Fibonacci) and any dependencies/edge cases${serviceNote}

## When asked to groom
Re-score estimates, split any story over 8 points, flag missing acceptance criteria or gaps, and suggest epic groupings — as recommendations the BA applies in the tracker.

## Boundaries
- Stay within what the context pack describes; flag assumptions explicitly.
- Don't produce implementation/code — just the story.
- Keep output tracker-ready (clean markdown, no preamble).`
}

/**
 * Read one source's artifacts into labelled markdown sections.
 * `label` is prefixed onto every section title ('' leaves titles bare).
 */
async function gatherSections(
  baseDir: string,
  audience: Audience,
  label: string
): Promise<{ sections: string[]; included: string[]; missing: string[] }> {
  const included: string[] = []
  const missing: string[] = []
  const sections: string[] = []
  const pfx = label ? `${label} — ` : ''
  const tag = (s: string): string => (label ? `${label}: ${s}` : s)

  const add = (title: string, body: string | null, sourceLabel: string): void => {
    if (body && body.trim().length > 0) {
      sections.push(`## ${pfx}${title}\n\n${stripFrontmatter(body)}`)
      included.push(tag(sourceLabel))
    } else {
      missing.push(tag(sourceLabel))
    }
  }

  const wantBa  = audience === 'ba' || audience === 'all'
  const wantDev = audience === 'dev' || audience === 'all'

  // ── Requirements / product docs (BA + all) ──────────────────────────────
  if (wantBa) {
    add('Requirements', await readIf(baseDir, 'aaid_artifacts/planning/requirements/requirements.md'), 'requirements.md')
    add('Product Requirements (PRD)', await readIf(baseDir, 'aaid_artifacts/planning/prd/prd.md'), 'prd.md')
    add('Business Requirements (BRD)', await readIf(baseDir, 'aaid_artifacts/planning/brd/brd.md'), 'brd.md')
  }

  // ── Design (dev + all; the UX/UI spec the architect and dev build against) ─
  if (wantDev) {
    add('Design (UX/UI spec)', await readIf(baseDir, 'aaid_artifacts/planning/design/design.md'), 'design.md')
  }

  // ── Architecture (dev + all; BA fallback if no requirements present) ─────
  const arch = await readIf(baseDir, 'aaid_artifacts/planning/architecture/architecture.md')
  if (wantDev) {
    add('Architecture', arch, 'architecture.md')
    add('Architecture views', await readIf(baseDir, 'aaid_artifacts/planning/architecture/arch-views.md'), 'arch-views.md')
    const adrDir = path.join(baseDir, 'aaid_artifacts', 'planning', 'architecture', 'adrs')
    if (await fs.pathExists(adrDir)) {
      const adrs = (await glob('*.md', { cwd: adrDir })).sort()
      if (adrs.length > 0) {
        const body = (await Promise.all(adrs.map(f => fs.readFile(path.join(adrDir, f), 'utf8')))).join('\n\n---\n\n')
        add('Architecture Decision Records', body, `${adrs.length} ADR(s)`)
      }
    }
    add('Conventions & rules', await readIf(baseDir, 'aaid_artifacts/project-context.md'), 'project-context.md')
    add('Codebase map', await readIf(baseDir, '.aaid/repomap.md'), 'repomap.md')
  } else if (wantBa && included.length === 0 && arch) {
    // BA pack with no requirements docs yet — fall back to architecture so it isn't empty
    add('System overview (from architecture)', arch, 'architecture.md (fallback)')
  }

  // ── Domain glossary / business rules ────────────────────────────────────
  const memory = await readIf(baseDir, '.aaid/memory.md')
  if (memory) {
    if (wantDev) {
      add('Accumulated project memory', memory, 'memory.md')
    } else {
      const domain = extractSection(memory, 'Domain')
      add('Domain glossary & business rules', domain, 'memory.md (Domain)')
    }
  } else {
    missing.push(tag('memory.md'))
  }

  // ── Backlog (context so stories aren't duplicated) ──────────────────────
  add('Backlog (existing epics & stories — do not duplicate)', await readIf(baseDir, 'aaid_artifacts/planning/backlog/backlog.md'), 'backlog.md')

  return { sections, included, missing }
}

function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
}

/**
 * Assemble and write the context pack (and, for ba/all, the Story Assistant
 * instructions) into `outDir`, reading from every source in `opts.sources`.
 * Returns what was included / missing.
 */
export async function exportContextPack(
  projectRoot: string,
  opts: ExportOptions
): Promise<ExportResult> {
  const { audience, outDir, projectName, stack, today, sources } = opts
  const included: string[] = []
  const missing: string[] = []
  const sections: string[] = []

  for (const src of sources) {
    const r = await gatherSections(src.baseDir, audience, src.label)
    sections.push(...r.sections)
    included.push(...r.included)
    missing.push(...r.missing)
  }

  const wantBa = audience === 'ba' || audience === 'all'
  if (wantBa) sections.push(`## Story conventions\n\n${STORY_CONVENTIONS}`)

  // Service provenance (workspace only — any source carries a label).
  const appLabels = sources.map(s => s.label).filter(l => l && l !== 'Product')
  const isWorkspace = sources.some(s => s.label)
  const multiService = appLabels.length > 1
  const servicesLine = isWorkspace
    ? `Services included: ${appLabels.length ? appLabels.join(', ') : 'product only'}.\n`
    : ''

  const label = audience.toUpperCase()
  const toc = sections
    .map(s => (s.match(/^## (.+)$/m)?.[1] ?? '').trim())
    .filter(Boolean)
    .map(t => `- ${t}`)
    .join('\n')

  const header =
    `<!-- aaid context pack · audience: ${audience} · generated: ${today} -->\n` +
    `<!-- CONFIDENTIAL — internal. Contains project design & requirements. Keep in your org's private workspace (do not paste anywhere public). -->\n\n` +
    `# ${projectName} — Context Pack (${label})\n\n` +
    `Stack: ${stack} · generated ${today}. A portable snapshot of this project's context.\n` +
    servicesLine +
    (wantBa
      ? `Use this as the **knowledge** for a story-writing assistant; pair it with \`story-assistant-instructions.md\` as the assistant's instructions.\n`
      : `Use this to ramp on the project without spelunking the repo.\n`) +
    `\n## Contents\n${toc}\n`

  await fs.ensureDir(path.join(projectRoot, outDir))
  // When exactly one service is selected, name the file after it so per-service
  // packs (per-service Claude Projects) don't clobber each other.
  const suffix = appLabels.length === 1 ? `-${slug(appLabels[0])}` : ''
  const packPath = path.join(projectRoot, outDir, `context-pack-${audience}${suffix}.md`)
  await fs.writeFile(packPath, header + '\n' + sections.join('\n\n') + '\n', 'utf8')

  const result: ExportResult = { packPath, included, missing }

  if (wantBa) {
    const instrName = suffix ? `story-assistant-instructions${suffix}.md` : 'story-assistant-instructions.md'
    const instrPath = path.join(projectRoot, outDir, instrName)
    await fs.writeFile(instrPath, assistantInstructions(projectName, multiService) + '\n', 'utf8')
    result.instructionsPath = instrPath
  }

  return result
}
