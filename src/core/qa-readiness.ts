import fs from 'fs-extra'
import path from 'path'
import { glob } from 'glob'

// ---------------------------------------------------------------------------
// Readiness check for QA automation — answers "is this project automatable
// yet?" before `aaid qa-automation setup` scaffolds anything.
// ---------------------------------------------------------------------------

export interface ReadinessCheck {
  name: string
  passed: boolean
  detail: string
  fix?: string
}

async function urlReachable(url: string, timeoutMs = 4000): Promise<boolean> {
  try {
    const g = globalThis as { fetch?: (u: string, init?: object) => Promise<{ ok: boolean; status: number }> }
    if (!g.fetch) return false
    const ac = new AbortController()
    const t = setTimeout(() => ac.abort(), timeoutMs)
    try {
      const res = await g.fetch(url, { signal: ac.signal, redirect: 'follow' } as object)
      return res.status > 0
    } finally {
      clearTimeout(t)
    }
  } catch {
    return false
  }
}

export async function checkQaReadiness(projectRoot: string, baseUrl?: string): Promise<ReadinessCheck[]> {
  const checks: ReadinessCheck[] = []

  // 1. aaid initialized
  const hasConfig = await fs.pathExists(path.join(projectRoot, 'aaid.config.yaml'))
  checks.push({
    name: 'aaid initialized',
    passed: hasConfig,
    detail: hasConfig ? 'aaid.config.yaml found' : 'no aaid.config.yaml in this directory',
    fix: hasConfig ? undefined : 'run `aaid init` first',
  })

  // 2. architecture artifact (selectors/flows come from knowing the app)
  const archPath = path.join(projectRoot, 'aaid_artifacts', 'planning', 'architecture', 'architecture.md')
  const hasArch = await fs.pathExists(archPath)
  checks.push({
    name: 'architecture doc',
    passed: hasArch,
    detail: hasArch ? 'planning/architecture/architecture.md present' : 'no architecture.md',
    fix: hasArch ? undefined : 'generate with /aaid-architecture (chat) or `aaid run architect`',
  })

  // 3. test plans OR tracked stories (something to automate against)
  const plans = await glob('aaid_artifacts/implementation/*/test-plan.md', { cwd: projectRoot })
  let storyCount = 0
  try {
    const statePath = path.join(projectRoot, '.aaid', 'state.json')
    if (await fs.pathExists(statePath)) {
      const state = JSON.parse(await fs.readFile(statePath, 'utf8')) as { tracking?: { stories?: unknown[] } }
      storyCount = state.tracking?.stories?.length ?? 0
    }
  } catch { /* tolerate a corrupt state file — reported by other commands */ }
  const hasWork = plans.length > 0 || storyCount > 0
  checks.push({
    name: 'test plans / stories',
    passed: hasWork,
    detail: plans.length > 0
      ? `${plans.length} test plan(s) found`
      : storyCount > 0
        ? `${storyCount} tracked story(ies), no test plans yet`
        : 'no test plans and no tracked stories',
    fix: hasWork && plans.length > 0 ? undefined : 'create one with /aaid-test-plan STORY-ID (chat) or `aaid test-plan STORY-ID`',
  })

  // 4. git repo (hooks + CI need it)
  const hasGit = await fs.pathExists(path.join(projectRoot, '.git'))
  checks.push({
    name: 'git repository',
    passed: hasGit,
    detail: hasGit ? '.git present' : 'not a git repository (CI workflow and hooks need one)',
    fix: hasGit ? undefined : 'run `git init`',
  })

  // 5. app reachable (only when a URL is provided)
  if (baseUrl) {
    const reachable = await urlReachable(baseUrl)
    checks.push({
      name: 'app reachable',
      passed: reachable,
      detail: reachable ? `${baseUrl} responded` : `${baseUrl} did not respond`,
      fix: reachable ? undefined : 'start your dev server, or correct BASE_URL',
    })
  }

  return checks
}
