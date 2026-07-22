import fs from 'fs-extra'
import path from 'path'
import { glob } from 'glob'

// ---------------------------------------------------------------------------
// QA automation status — derived entirely by SCANNING, no stored state:
//   test-plan.md files  → the test cases (TCs) + AC→TC traceability
//   spec files' tags    → which TCs are automated (and where)
//   reports/last-run.json → pass/fail per TC from the latest run
// Truth lives in files that actually exist; nothing can drift.
// ---------------------------------------------------------------------------

export interface ParsedTestPlan {
  tcs: string[]                        // ['TC-1', ...]
  acs: string[]                        // ['AC-1', ...]
  priorities: Record<string, string>   // 'TC-1' -> 'P1'
  acToTc: Record<string, string[]>     // 'AC-1' -> ['TC-1', 'TC-4']
}

export function parseTestPlan(md: string): ParsedTestPlan {
  const uniq = (arr: string[]): string[] => [...new Set(arr)]
  const tcs = uniq(md.match(/\bTC-\d+\b/g) ?? [])
  const acs = uniq(md.match(/\bAC-\d+\b/g) ?? [])

  const priorities: Record<string, string> = {}
  const acToTc: Record<string, string[]> = {}

  for (const line of md.split('\n')) {
    const lineTcs = uniq(line.match(/\bTC-\d+\b/g) ?? [])
    const lineAcs = uniq(line.match(/\bAC-\d+\b/g) ?? [])
    const prio = line.match(/\bP([123])\b/)

    // Priority: a line that defines/mentions exactly one TC with a P-level
    if (prio && lineTcs.length === 1 && !priorities[lineTcs[0]]) {
      priorities[lineTcs[0]] = `P${prio[1]}`
    }
    // Traceability: a table row pairing AC(s) with TC(s)
    if (line.includes('|') && lineAcs.length > 0 && lineTcs.length > 0) {
      for (const ac of lineAcs) {
        acToTc[ac] = uniq([...(acToTc[ac] ?? []), ...lineTcs])
      }
    }
  }
  return { tcs, acs, priorities, acToTc }
}

/** story -> tc -> spec files (relative to the suite dir). Scanned from tags. */
export async function scanSpecTags(suiteDir: string): Promise<Record<string, Record<string, string[]>>> {
  const byStory: Record<string, Record<string, string[]>> = {}
  if (!(await fs.pathExists(suiteDir))) return byStory
  const specs = await glob('tests/**/*.spec.ts', { cwd: suiteDir })
  for (const rel of specs) {
    const raw = await fs.readFile(path.join(suiteDir, rel), 'utf8')
    // Strip comments — tags only count in real code (a comment like
    // "// see TC-2 in the plan" must not register as automated coverage).
    const content = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
    const stories = [...new Set(content.match(/@(STORY-[A-Za-z0-9_]+)/g) ?? [])].map(t => t.slice(1))
    const tcs = [...new Set(content.match(/@(TC-\d+)/g) ?? [])].map(t => t.slice(1))
    for (const story of stories) {
      byStory[story] = byStory[story] ?? {}
      for (const tc of tcs) {
        byStory[story][tc] = [...(byStory[story][tc] ?? []), rel]
      }
    }
  }
  return byStory
}

/** 'TC-3' -> 'passed' | 'failed', from the latest Playwright JSON report. */
export async function readLastRun(suiteDir: string): Promise<Record<string, 'passed' | 'failed'>> {
  const result: Record<string, 'passed' | 'failed'> = {}
  const reportPath = path.join(suiteDir, 'reports', 'last-run.json')
  if (!(await fs.pathExists(reportPath))) return result

  interface SpecNode { title?: string; ok?: boolean; tags?: string[]; tests?: Array<{ results?: Array<{ status?: string }> }> }
  interface SuiteNode { suites?: SuiteNode[]; specs?: SpecNode[] }

  let report: SuiteNode
  try {
    report = JSON.parse(await fs.readFile(reportPath, 'utf8')) as SuiteNode
  } catch {
    return result
  }

  const visit = (node: SuiteNode): void => {
    for (const s of node.suites ?? []) visit(s)
    for (const spec of node.specs ?? []) {
      const tags = (spec.tags ?? []).map(t => (t.startsWith('@') ? t.slice(1) : t))
      const inTitle = (spec.title?.match(/@(TC-\d+)/g) ?? []).map(t => t.slice(1))
      const tcTags = [...tags.filter(t => /^TC-\d+$/.test(t)), ...inTitle]
      const passed = spec.ok ?? (spec.tests ?? []).every(t =>
        (t.results ?? []).every(r => r.status === 'passed' || r.status === 'expected' || r.status === 'skipped')
      )
      for (const tc of tcTags) {
        // a failure anywhere for a TC outranks a pass elsewhere
        if (result[tc] !== 'failed') result[tc] = passed ? 'passed' : 'failed'
      }
    }
  }
  visit(report)
  return result
}

export interface StoryQaStatus {
  storyId: string
  tcTotal: number
  tcAutomated: number
  tcFailing: string[]
  acTotal: number
  acCovered: number
  gaps: string[]
  specsByTc: Record<string, string[]>
}

export async function computeQaStatus(projectRoot: string, suiteDir: string): Promise<StoryQaStatus[]> {
  const planPaths = await glob('aaid_artifacts/implementation/*/test-plan.md', { cwd: projectRoot })
  const byStory = await scanSpecTags(suiteDir)
  const lastRun = await readLastRun(suiteDir)

  const statuses: StoryQaStatus[] = []
  for (const rel of planPaths.sort()) {
    const storyId = path.basename(path.dirname(rel))
    const plan = parseTestPlan(await fs.readFile(path.join(projectRoot, rel), 'utf8'))
    const automated = byStory[storyId] ?? {}
    const automatedTcs = plan.tcs.filter(tc => (automated[tc] ?? []).length > 0)

    const gaps: string[] = []
    for (const ac of plan.acs) {
      if ((plan.acToTc[ac] ?? []).length === 0) gaps.push(`${ac} has no covering test case`)
    }
    for (const tc of plan.tcs) {
      if (plan.priorities[tc] === 'P1' && !automatedTcs.includes(tc)) gaps.push(`${tc} (P1) not automated`)
    }

    const acCovered = plan.acs.filter(ac =>
      (plan.acToTc[ac] ?? []).some(tc => automatedTcs.includes(tc))
    ).length

    statuses.push({
      storyId,
      tcTotal: plan.tcs.length,
      tcAutomated: automatedTcs.length,
      tcFailing: automatedTcs.filter(tc => lastRun[tc] === 'failed'),
      acTotal: plan.acs.length,
      acCovered,
      gaps,
      specsByTc: automated,
    })
  }
  return statuses
}
