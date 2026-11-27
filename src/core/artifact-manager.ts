import fs from 'fs-extra'
import path from 'path'
import type { ArtifactKind, Epic, Story, Sprint, ChangelogEntry, DeferredItem } from '../types/artifact.types.js'

const DEFAULT_HTML_TEMPLATE = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>{{title}}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@500;600;700&family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&display=swap" rel="stylesheet">
<style>
  :root {
    --ink: #0B1220;
    --ink-soft: #333B49;
    --muted: #667085;
    --paper: #FFFFFF;
    --paper-alt: #F5F6F8;
    --line: #E1E4E9;
    --accent: #0E7C86;
    --accent-dark: #0A5C64;
    --accent-soft: #E4F2F1;
    --code-bg: #0B1220;
    --code-text: #E7ECF3;
    --font-display: 'Space Grotesk', 'Segoe UI', sans-serif;
    --font-body: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    --font-mono: 'JetBrains Mono', 'Fira Code', 'Courier New', monospace;
  }

  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

  body {
    font-family: var(--font-body);
    font-size: 15px;
    line-height: 1.7;
    color: var(--ink-soft);
    background: var(--paper);
    -webkit-font-smoothing: antialiased;
  }

  /* ---------- COVER ---------- */
  .cover {
    position: relative;
    min-height: 100vh;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    padding: 72px 80px 56px;
    page-break-after: always;
    background-image:
      radial-gradient(circle, #D8DCE2 1px, transparent 1px);
    background-size: 22px 22px;
    background-position: -6px -6px;
    overflow: hidden;
  }
  .cover::after {
    content: "";
    position: absolute;
    inset: 0;
    background: linear-gradient(180deg, rgba(255,255,255,0) 55%, var(--paper) 96%);
    pointer-events: none;
  }
  .cover-top {
    position: relative;
    z-index: 1;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .eyebrow {
    font-family: var(--font-mono);
    font-size: 11px;
    letter-spacing: 0.14em;
    color: var(--muted);
    text-transform: uppercase;
  }
  .logo-slot {
    width: 132px;
    height: 44px;
    border: 1px dashed #C7CBD2;
    border-radius: 4px;
    display: flex;
    align-items: center;
    justify-content: center;
    color: #9CA3AF;
    font-family: var(--font-mono);
    font-size: 10px;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    background: rgba(255,255,255,0.6);
  }

  .cover-main {
    position: relative;
    z-index: 1;
    max-width: 760px;
  }
  .project-tag {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    border: 1px solid var(--accent);
    color: var(--accent-dark);
    font-family: var(--font-mono);
    font-size: 12px;
    letter-spacing: 0.04em;
    padding: 5px 12px;
    border-radius: 3px;
    margin-bottom: 28px;
    background: var(--accent-soft);
  }
  .project-tag::before {
    content: "";
    width: 6px;
    height: 6px;
    background: var(--accent);
    border-radius: 1px;
    display: inline-block;
  }
  .cover h1 {
    font-family: var(--font-display);
    font-size: 46px;
    font-weight: 700;
    color: var(--ink);
    line-height: 1.15;
    letter-spacing: -0.01em;
  }

  /* Document control block — engineering title-block convention */
  .doc-block {
    position: relative;
    z-index: 1;
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    border-top: 1px solid var(--ink);
    margin-top: 48px;
  }
  .doc-block div {
    padding: 14px 20px 0 0;
    border-right: 1px solid var(--line);
  }
  .doc-block div:last-child { border-right: none; padding-right: 0; }
  .doc-field-label {
    display: block;
    font-family: var(--font-mono);
    font-size: 10px;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--muted);
    margin-bottom: 5px;
  }
  .doc-field-value {
    font-family: var(--font-mono);
    font-size: 13px;
    color: var(--ink);
    font-weight: 500;
  }

  /* ---------- CONTENT ---------- */
  .content { max-width: 820px; margin: 0 auto; padding: 64px 80px 100px; counter-reset: section; }

  h1, h2, h3, h4, h5, h6 { font-family: var(--font-display); font-weight: 600; line-height: 1.3; color: var(--ink); margin-top: 2.1em; margin-bottom: 0.6em; page-break-after: avoid; }
  .content > h1:first-child, .content > h2:first-child { margin-top: 0; }

  h1 { font-size: 30px; font-weight: 700; border-bottom: 2px solid var(--ink); padding-bottom: 14px; }

  h2 { font-size: 22px; padding-bottom: 10px; border-bottom: 1px solid var(--line); counter-increment: section; display: flex; align-items: baseline; gap: 10px; }
  h2::before {
    content: counter(section, decimal-leading-zero);
    font-family: var(--font-mono);
    font-size: 14px;
    font-weight: 500;
    color: var(--accent);
    flex-shrink: 0;
  }

  h3 { font-size: 18px; }
  h4 { font-size: 15px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); }

  p { margin-bottom: 1em; }
  a { color: var(--accent-dark); text-decoration: none; border-bottom: 1px solid var(--accent-soft); }
  a:hover { border-bottom-color: var(--accent-dark); }
  strong { font-weight: 700; color: var(--ink); }
  em { font-style: italic; }

  ul, ol { margin: 0.5em 0 1em 1.4em; }
  li { margin-bottom: 0.35em; }
  li > ul, li > ol { margin-top: 0.35em; margin-bottom: 0; }
  ul > li::marker { color: var(--accent); }

  blockquote { border-left: 3px solid var(--accent); padding: 10px 22px; margin: 1.2em 0; background: var(--paper-alt); border-radius: 0 4px 4px 0; color: var(--ink-soft); page-break-inside: avoid; }

  code { font-family: var(--font-mono); font-size: 13px; background: var(--paper-alt); padding: 2px 6px; border-radius: 3px; color: var(--accent-dark); }
  pre { background: var(--code-bg); border-radius: 6px; padding: 20px 24px; overflow-x: auto; margin: 1em 0 1.6em; page-break-inside: avoid; }
  pre code { background: none; padding: 0; color: var(--code-text); font-size: 13px; border-radius: 0; }

  table { width: 100%; border-collapse: collapse; margin: 1em 0 1.6em; font-size: 13.5px; page-break-inside: avoid; }
  th { background: var(--ink); color: #fff; text-align: left; padding: 10px 14px; font-weight: 600; font-family: var(--font-mono); font-size: 11.5px; letter-spacing: 0.03em; text-transform: uppercase; }
  td { padding: 10px 14px; border-bottom: 1px solid var(--line); vertical-align: top; }
  tr:nth-child(even) td { background: var(--paper-alt); }
  tr:hover td { background: var(--accent-soft); }

  hr { border: none; border-top: 1px solid var(--line); margin: 2.4em 0; }

  .content-footer {
    max-width: 820px;
    margin: 0 auto;
    padding: 24px 80px 40px;
    border-top: 1px solid var(--line);
    display: flex;
    justify-content: space-between;
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--muted);
    letter-spacing: 0.03em;
  }

  @media print {
    body { font-size: 12.5px; color: #1a1a2e; }
    * { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
    .cover { min-height: auto; padding: 50px 56px 40px; background-size: 18px 18px; }
    .content { padding: 40px 56px; }
    .content-footer { padding: 20px 56px 30px; }
    pre { background: #f4f5f7; border: 1px solid var(--line); }
    pre code { color: #1a1a2e; }
  }

  @media (max-width: 640px) {
    .cover { padding: 40px 28px 32px; }
    .cover h1 { font-size: 30px; }
    .doc-block { grid-template-columns: repeat(2, 1fr); row-gap: 16px; }
    .content { padding: 40px 24px 60px; }
    .content-footer { padding: 20px 24px 32px; flex-direction: column; gap: 6px; }
  }
</style>
</head>
<body>

  <div class="cover">
    <div class="cover-top">
      <span class="eyebrow">Internal Document</span>
      <div class="logo-slot">Your Logo</div>
    </div>

    <div class="cover-main">
      <span class="project-tag">{{project_name}}</span>
      <h1>{{title}}</h1>
    </div>

    <div class="doc-block">
      <div>
        <span class="doc-field-label">Version</span>
        <span class="doc-field-value">v1.0</span>
      </div>
      <div>
        <span class="doc-field-label">Status</span>
        <span class="doc-field-value">Draft</span>
      </div>
      <div>
        <span class="doc-field-label">Date</span>
        <span class="doc-field-value">{{date}}</span>
      </div>
      <div>
        <span class="doc-field-label">Owner</span>
        <span class="doc-field-value">{{owner_name}}</span>
      </div>
    </div>
  </div>

  <div class="content">
    {{content}}
  </div>

  <div class="content-footer">
    <span>{{project_name}}</span>
    <span>{{title}}</span>
  </div>

</body>
</html>`

const PLANNING_FILENAMES: Record<string, string> = {
  'requirements':       'requirements.md',
  'project-plan':       'project-plan.md',
  'roadmap':            'roadmap.md',
  'brd':                'brd.md',
  'prd':                'prd.md',
  'srs':                'srs.md',
  'design':             'design.md',
  'architecture':       'architecture.md',
  'competitor-analysis':'competitor-analysis.md',
  'gtm':                'gtm.md',
  'backlog':            'backlog.md',
  'test-strategy':      'test-strategy.md',
  'threat-model':       'threat-model.md',
  'code-review':        'code-review.md',
  'documentation':      'documentation.md',
  'deployment':         'deployment.md',
}

export class ArtifactManager {
  private artifactsRoot: string
  private projectRoot: string
  /**
   * Repo-relative paths written since the last drain. Commit attribution needs to
   * know which files an agent run actually produced, so every write funnels
   * through recordWrite() and `takeWrittenPaths()` hands the list to the caller
   * building the state history entry.
   */
  private writtenPaths: string[] = []

  constructor(projectRoot: string) {
    this.projectRoot   = projectRoot
    this.artifactsRoot = path.join(projectRoot, 'aaid_artifacts')
  }

  /** Records an absolute path as written and returns it unchanged. */
  private recordWrite(absPath: string): string {
    const rel = path.relative(this.projectRoot, absPath).split(path.sep).join('/')
    if (!this.writtenPaths.includes(rel)) this.writtenPaths.push(rel)
    return absPath
  }

  /**
   * Registers a file written outside this class — the dev agent writes source and
   * test files straight to disk, and commit attribution must see them too.
   */
  noteWrite(absPath: string): void {
    this.recordWrite(absPath)
  }

  /** Returns paths written since the previous call, and clears the list. */
  takeWrittenPaths(): string[] {
    const written = this.writtenPaths
    this.writtenPaths = []
    return written
  }

  async ensureStructure(): Promise<void> {
    await fs.ensureDir(path.join(this.artifactsRoot, 'planning', 'architecture', 'adrs'))
    await fs.ensureDir(path.join(this.artifactsRoot, 'implementation'))
    await fs.ensureDir(path.join(this.artifactsRoot, 'sprints'))
    await fs.ensureDir(path.join(this.artifactsRoot, 'standups'))
    await fs.ensureDir(path.join(this.artifactsRoot, 'logs'))
    await fs.ensureDir(path.join(this.artifactsRoot, 'docs'))
    await fs.ensureDir(path.join(this.artifactsRoot, 'templates'))
    await fs.ensureDir(path.join(this.artifactsRoot, 'exports'))
    await fs.ensureDir(path.join(this.artifactsRoot, 'reports'))
    await fs.ensureFile(path.join(this.artifactsRoot, 'planning', '.gitkeep'))
    await fs.ensureFile(path.join(this.artifactsRoot, 'implementation', '.gitkeep'))
  }

  async writeDefaultTemplate(): Promise<void> {
    const templatePath = path.join(this.artifactsRoot, 'templates', 'default.html')
    if (await fs.pathExists(templatePath)) return
    await fs.outputFile(templatePath, DEFAULT_HTML_TEMPLATE, 'utf8')
  }

  // ── Versioning (git-free history) ──────────────────────────────────────────
  /**
   * Snapshot the current root-level files of a deliverable folder into
   * `versions/vNNN-YYYY-MM-DD/` before they are overwritten. Keeps a full
   * history for non-git users without disturbing the always-current root file.
   * Pass `only` to snapshot a specific subset (e.g. dev-authored files).
   */
  private async snapshotVersion(deliverableDir: string, only?: string[]): Promise<void> {
    if (!(await fs.pathExists(deliverableDir))) return
    const entries = await fs.readdir(deliverableDir, { withFileTypes: true })
    let files = entries.filter(e => e.isFile() && !e.name.startsWith('.')).map(e => e.name)
    if (only) files = files.filter(f => only.includes(f))
    if (files.length === 0) return

    const versionsDir = path.join(deliverableDir, 'versions')
    await fs.ensureDir(versionsDir)
    const existing = (await fs.readdir(versionsDir)).filter(f => /^v\d{3}-/.test(f))
    const n        = existing.length + 1
    const date     = new Date().toISOString().slice(0, 10)
    const snapDir  = path.join(versionsDir, `v${String(n).padStart(3, '0')}-${date}`)
    await fs.ensureDir(snapDir)
    for (const f of files) {
      await fs.copy(path.join(deliverableDir, f), path.join(snapDir, f))
    }
  }

  // ── Planning artifacts  →  planning/<base>/<base>.md (+ versions/) ──────────
  private planningPaths(kind: ArtifactKind): { dir: string; file: string } {
    const filename = PLANNING_FILENAMES[kind]
    if (!filename) throw new Error(`Unknown planning artifact kind: ${kind}`)
    const base = filename.replace(/\.md$/, '')
    const dir  = path.join(this.artifactsRoot, 'planning', base)
    return { dir, file: path.join(dir, filename) }
  }

  async writePlanningArtifact(kind: ArtifactKind, content: string): Promise<string> {
    const { dir, file } = this.planningPaths(kind)
    await this.snapshotVersion(dir)
    const now    = new Date().toISOString()
    const header = `---\nartifact: ${kind}\ngenerated_by: aaid\ncreated: ${now}\nupdated: ${now}\nstatus: draft\n---\n\n`
    await fs.outputFile(file, header + content)
    return this.recordWrite(file)
  }

  /**
   * Writes a companion file next to a planning deliverable — e.g. the rendered
   * `roadmap.html` beside `roadmap.md`. Does not snapshot: call this *after*
   * writePlanningArtifact, whose snapshot already captured the previous siblings.
   */
  async writePlanningSibling(kind: ArtifactKind, filename: string, content: string): Promise<string> {
    const { dir } = this.planningPaths(kind)
    const file = path.join(dir, filename)
    await fs.outputFile(file, content, 'utf8')
    return this.recordWrite(file)
  }

  async readPlanningArtifact(kind: ArtifactKind): Promise<string | null> {
    const filename = PLANNING_FILENAMES[kind]
    if (!filename) return null
    const { file } = this.planningPaths(kind)
    if (!(await fs.pathExists(file))) return null
    return fs.readFile(file, 'utf8')
  }

  // ── Implementation artifacts  →  implementation/<STORY-ID>/ ─────────────────
  private storyDir(storyId: string): string {
    return path.join(this.artifactsRoot, 'implementation', storyId)
  }

  async writeSprint(sprint: Sprint): Promise<string> {
    const dir      = path.join(this.artifactsRoot, 'sprints', sprint.id)
    await fs.ensureDir(dir)
    const filePath = path.join(dir, 'summary.md')
    await fs.outputFile(filePath, this.renderSprint(sprint))
    return this.recordWrite(filePath)
  }

  async writeEpic(epic: Epic): Promise<string> {
    const dir      = path.join(this.artifactsRoot, 'implementation', '_epics')
    await fs.ensureDir(dir)
    const filePath = path.join(dir, `${epic.id}.md`)
    await fs.outputFile(filePath, this.renderEpic(epic))
    return this.recordWrite(filePath)
  }

  /** Dev-authored implementation record → implementation/<STORY-ID>/impl-notes.md */
  async writeStory(story: Story, options?: { implementationNotes?: string; satisfiedCriteria?: string[] }): Promise<string> {
    const dir      = this.storyDir(story.id)
    await this.snapshotVersion(dir, ['impl-notes.md', 'review.md'])
    await fs.ensureDir(dir)
    const filePath = path.join(dir, 'impl-notes.md')
    await fs.outputFile(filePath, this.renderStory(story, options))
    return this.recordWrite(filePath)
  }

  async updateStory(story: Story, updates: { implementationNotes?: string; satisfiedCriteria?: string[] }): Promise<void> {
    await this.writeStory(story, updates)
  }

  async appendDailyLog(entry: string): Promise<void> {
    const date     = new Date().toISOString().slice(0, 10)
    const dir      = path.join(this.artifactsRoot, 'logs')
    await fs.ensureDir(dir)
    const filePath = path.join(dir, `daily-${date}.md`)
    await fs.appendFile(filePath, `\n- ${new Date().toISOString().slice(11, 16)} ${entry}`)
  }

  async appendChangelog(entry: ChangelogEntry): Promise<void> {
    const dir      = path.join(this.artifactsRoot, 'logs')
    await fs.ensureDir(dir)
    const filePath = path.join(dir, 'changelog.md')
    const line     = `- ${entry.timestamp.slice(0, 10)} ${entry.description} (${entry.agent})\n`
    await fs.appendFile(filePath, line)
  }

  async appendDeferred(item: DeferredItem): Promise<void> {
    const dir      = path.join(this.artifactsRoot, 'logs')
    await fs.ensureDir(dir)
    const filePath = path.join(dir, 'deferred.md')
    const row      = `| ${item.id} | ${item.originalId} | ${item.reason} | ${item.deferredFrom} | ${item.revisitBy ?? '-'} |\n`
    await fs.appendFile(filePath, row)
  }

  async writeADR(number: number, title: string, content: string): Promise<string> {
    const slug     = title.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '')
    const filename = `ADR-${String(number).padStart(3, '0')}-${slug}.md`
    const filePath = path.join(this.artifactsRoot, 'planning', 'architecture', 'adrs', filename)
    await fs.outputFile(filePath, content)
    return this.recordWrite(filePath)
  }

  async nextAdrNumber(): Promise<number> {
    const adrsDir = path.join(this.artifactsRoot, 'planning', 'architecture', 'adrs')
    await fs.ensureDir(adrsDir)
    const files = await fs.readdir(adrsDir)
    const adrs  = files.filter(f => /^ADR-\d+/.test(f))
    return adrs.length + 1
  }

  private renderSprint(sprint: Sprint): string {
    return `---
artifact: sprint
id: ${sprint.id}
status: ${sprint.status}
start: ${sprint.startDate}
end: ${sprint.endDate}
---

# ${sprint.id} — ${sprint.goal}

## Goal
${sprint.goal}

## Committed stories
| Story | Status |
|-------|--------|
${sprint.committedStoryIds.map(id => `| ${id} | backlog |`).join('\n')}

## Progress: 0% (0/${sprint.committedStoryIds.length} done)
`
  }

  private renderEpic(epic: Epic): string {
    return `---
artifact: epic
id: ${epic.id}
status: ${epic.status}
created: ${epic.createdAt}
---

# ${epic.id}: ${epic.title}

${epic.description}

## Stories
${epic.storyIds.map(id => `- ${id}`).join('\n') || '_none yet_'}
`
  }

  private renderStory(story: Story, opts?: { implementationNotes?: string; satisfiedCriteria?: string[] }): string {
    const satisfied = opts?.satisfiedCriteria ?? []
    const acs = story.acceptanceCriteria
      .map((ac, i) => {
        const id      = `AC-${i + 1}`
        const checked = satisfied.includes(id) ? 'x' : ' '
        return `- [${checked}] ${id}: ${ac}`
      })
      .join('\n')

    return `---
artifact: story
id: ${story.id}
epic: ${story.epicId}
sprint: ${story.sprintId ?? 'unassigned'}
status: ${story.status}
story_points: ${story.storyPoints ?? '?'}
created: ${story.createdAt}
updated: ${story.updatedAt}
---

# ${story.id}: ${story.title}

**As a** ${story.asA}
**I want** ${story.iWant}
**so that** ${story.soThat}

## Acceptance criteria
${acs}

## Implementation notes
${opts?.implementationNotes ?? '_filled by dev agent_'}

## Gate results
_filled by gate runner_

## Status history
- ${story.createdAt.slice(0, 16)} — created (${story.status})
`
  }
}
