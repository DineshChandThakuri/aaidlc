import os from 'os'
import path from 'path'
import fs from 'fs-extra'
import { exportContextPack, type Audience, type ExportSource } from '../core/context-export.js'

function tmpDir(): string {
  return path.join(os.tmpdir(), `aaid-ctx-${Date.now()}-${Math.random().toString(36).slice(2)}`)
}

async function seed(dir: string): Promise<void> {
  const a = (rel: string, body: string): Promise<void> =>
    fs.outputFile(path.join(dir, rel), body, 'utf8')
  await a('aaid_artifacts/planning/requirements/requirements.md', '---\nartifact: requirements\n---\n\n# Requirements\nUsers can delete their profile.')
  await a('aaid_artifacts/planning/architecture/architecture.md', '# Architecture\nModular monolith with a repository layer.')
  await a('aaid_artifacts/planning/backlog/backlog.md', '# Backlog\nE-01 Profiles')
  await a('.aaid/repomap.md', '# Repo map\nsrc/profile/profile.service.ts')
  await a('.aaid/memory.md', '# Project Memory\n\n## Decisions\n- x\n\n## Domain\n- A profile can belong to multiple orgs.\n\n## Notes\n- y\n')
}

// Convenience wrapper for the single-source (single-app) case.
function run(
  dir: string,
  audience: Audience,
  sources: ExportSource[] = [{ label: '', baseDir: dir }],
): ReturnType<typeof exportContextPack> {
  return exportContextPack(dir, {
    audience,
    outDir: 'aaid_artifacts/exports',
    projectName: 'demo',
    stack: 'typescript',
    today: '2026-07-08',
    sources,
  })
}

describe('context-export', () => {
  let dir: string
  beforeEach(async () => { dir = tmpDir(); await fs.ensureDir(dir); await seed(dir) })
  afterEach(async () => { await fs.remove(dir) })

  test('BA pack: requirements + domain glossary + story conventions; NOT repomap; + instructions', async () => {
    const r = await run(dir, 'ba')
    const pack = await fs.readFile(r.packPath, 'utf8')

    expect(r.packPath.replace(/\\/g, '/')).toContain('exports/context-pack-ba.md')
    expect(pack).toContain('audience: ba')
    expect(pack).toContain('# Requirements') // section title
    expect(pack).toContain('Users can delete their profile')
    expect(pack).toContain('A profile can belong to multiple orgs') // domain glossary only
    expect(pack).toContain('Story conventions')
    expect(pack).not.toContain('src/profile/profile.service.ts') // repomap excluded for BA
    expect(pack).not.toContain('## Decisions')                    // full memory excluded for BA

    // instructions emitted for BA
    expect(r.instructionsPath).toBeDefined()
    const instr = await fs.readFile(r.instructionsPath!, 'utf8')
    expect(instr).toContain('Story Assistant')
    expect(instr).toContain('demo')
  })

  test('dev pack: architecture + repomap + full memory; NO story-assistant instructions', async () => {
    const r = await run(dir, 'dev')
    const pack = await fs.readFile(r.packPath, 'utf8')

    expect(r.packPath.replace(/\\/g, '/')).toContain('context-pack-dev.md')
    expect(pack).toContain('Modular monolith')
    expect(pack).toContain('src/profile/profile.service.ts') // repomap included
    expect(pack).toContain('Accumulated project memory')     // full memory
    expect(r.instructionsPath).toBeUndefined()
  })

  test('frontmatter is stripped from bundled sections', async () => {
    const r = await run(dir, 'ba')
    const pack = await fs.readFile(r.packPath, 'utf8')
    expect(pack).not.toContain('artifact: requirements')
  })

  test('missing artifacts are reported, not fatal', async () => {
    const bare = tmpDir(); await fs.ensureDir(bare)
    const r = await run(bare, 'ba')
    expect(await fs.pathExists(r.packPath)).toBe(true)
    expect(r.missing).toContain('requirements.md')
    await fs.remove(bare)
  })

  // ── Multi-service (workspace) ────────────────────────────────────────────
  describe('workspace / multi-service', () => {
    let root: string
    beforeEach(async () => {
      root = tmpDir()
      // Product-level (workspace root): shared requirements + product memory Domain.
      await fs.outputFile(path.join(root, 'aaid_artifacts/planning/requirements/requirements.md'),
        '# Product Requirements\nShared: every user belongs to one org.')
      await fs.outputFile(path.join(root, '.aaid/memory.md'),
        '# Memory\n\n## Domain\n- Org is the top-level tenant.\n')
      // Service A: plan-module-api with its own requirements + domain.
      await fs.outputFile(path.join(root, 'plan-module-api/aaid_artifacts/planning/requirements/requirements.md'),
        '# API Requirements\nExpose /plans CRUD endpoints.')
      await fs.outputFile(path.join(root, 'plan-module-api/.aaid/memory.md'),
        '# Memory\n\n## Domain\n- A Plan has many Milestones.\n')
      // Service B: plan-module-web with its own requirements.
      await fs.outputFile(path.join(root, 'plan-module-web/aaid_artifacts/planning/requirements/requirements.md'),
        '# Web Requirements\nRender the plan board.')
    })
    afterEach(async () => { await fs.remove(root) })

    test('bundles product + all selected services, each section labelled', async () => {
      const r = await run(root, 'ba', [
        { label: 'Product', baseDir: root },
        { label: 'plan-module-api', baseDir: path.join(root, 'plan-module-api') },
        { label: 'plan-module-web', baseDir: path.join(root, 'plan-module-web') },
      ])
      const pack = await fs.readFile(r.packPath, 'utf8')

      // Labelled section headings per source.
      expect(pack).toContain('## Product — Requirements')
      expect(pack).toContain('## plan-module-api — Requirements')
      expect(pack).toContain('## plan-module-web — Requirements')
      // Content from each service.
      expect(pack).toContain('Expose /plans CRUD endpoints')
      expect(pack).toContain('Render the plan board')
      // Per-service domain glossaries both present.
      expect(pack).toContain('A Plan has many Milestones')
      expect(pack).toContain('Org is the top-level tenant')
      // Provenance header + service-aware instructions.
      expect(pack).toContain('Services included: plan-module-api, plan-module-web')
      const instr = await fs.readFile(r.instructionsPath!, 'utf8')
      expect(instr).toContain('Multiple services')
    })

    test('single selected service gets a service-suffixed filename', async () => {
      const r = await run(root, 'ba', [
        { label: 'Product', baseDir: root },
        { label: 'plan-module-api', baseDir: path.join(root, 'plan-module-api') },
      ])
      expect(r.packPath.replace(/\\/g, '/')).toContain('context-pack-ba-plan-module-api.md')
      expect(r.instructionsPath!.replace(/\\/g, '/')).toContain('story-assistant-instructions-plan-module-api.md')
      const pack = await fs.readFile(r.packPath, 'utf8')
      expect(pack).toContain('Expose /plans CRUD endpoints')
      expect(pack).not.toContain('Render the plan board') // web not selected
    })
  })
})
