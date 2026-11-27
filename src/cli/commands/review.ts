import { Command } from 'commander'
import ora from 'ora'
import path from 'path'
import fs from 'fs-extra'
import inquirer from 'inquirer'
import { loadConfig } from '../../core/config-loader.js'
import { createAIClient, keySourceFrom } from '../../core/ai-client.js'
import { logger } from '../../core/logger.js'
import { stackLabel } from '../../types/config.types.js'
import type { AaidConfig } from '../../types/config.types.js'

// Planning artifacts that can be reviewed → planning/<base>/<base>.md
const ARTIFACTS = ['requirements', 'brd', 'prd', 'srs', 'design', 'architecture', 'backlog', 'gtm', 'project-plan', 'roadmap']

const SYSTEM =
  'You are an adversarial reviewer. You are not here to rubber-stamp — you find real problems and report them with evidence. A finding with no evidence is not a finding.'

function artifactPrompt(name: string, content: string, context: string | null, config: AaidConfig): string {
  return `Adversarially review this **${name}** for the project ${config.project.name} (${stackLabel(config)}).

${context ? `## Project context\n${context}\n\n` : ''}## ${name}
${content}

## Your task
Review as a panel of independent reviewers, each owning one lens and allowed to disagree — then synthesize:
- **Skeptic** (internal consistency): contradictions, IDs referenced but undefined, an assumption marked both open and resolved.
- **Builder** (completeness & feasibility): missing acceptance criteria, undefined terms, unhandled states, designs that won't hold (stale versions, capacity math, security boundaries).
- **Breaker** (ambiguity & edge cases): anything two engineers could build differently; edge cases the doc omits.
- **Tester** (testability): requirements with no observable pass/fail.

Merge the panel's findings, drop duplicates, and severity-tag what survives (on a severity disagreement, take the higher).

Output a markdown document with this exact shape:

\`\`\`
---
artifact: ${name}
reviewed: <today YYYY-MM-DD>
verdict: READY | READY_WITH_FIXES | NOT_READY
critical: <n>
high: <n>
medium: <n>
low: <n>
---

# ${name} — Adversarial Review

## Findings
- [CRITICAL|HIGH|MEDIUM|LOW] <section/ID> — <problem>. Fix: <concrete change>.
  (one line per finding; omit the section if there are none)

## Verdict
**<READY | READY_WITH_FIXES | NOT_READY>** — <2–3 sentence rationale>
\`\`\`

Verdict rules: any CRITICAL → NOT_READY; 3+ HIGH → NOT_READY; 1–2 HIGH → READY_WITH_FIXES; only MEDIUM/LOW → READY. Output only the document.`
}

function codePrompt(label: string, content: string, config: AaidConfig): string {
  return `Perform a thorough PR-style code review of ${label} for the project ${config.project.name} (${stackLabel(config)}).

## Code
${content}

## Your task
Review through three independent lenses — **Correctness** (bugs, logic, error paths), **Security** (injection, secrets, auth, unsafe input), and **Maintainability** (design, naming, testability) — then merge into a markdown review: inline comments grouped by file as \`FILE:LINE — [SEVERITY] description\` (severities BLOCKER / MAJOR / MINOR / NIT) each with a suggested fix; pattern adherence; quality scores (1–5) for readability, testability, error handling, type safety, complexity; security red flags; and a final verdict APPROVED | APPROVED_WITH_COMMENTS | CHANGES_REQUESTED (any BLOCKER or 3+ MAJOR → CHANGES_REQUESTED; 1–2 MAJOR → APPROVED_WITH_COMMENTS; else APPROVED). Output only the document.`
}

function verdictLine(review: string): string | null {
  const m = review.match(/verdict:\s*([A-Z_]+)/i) || review.match(/\*\*(READY[A-Z_]*|NOT_READY|APPROVED[A-Z_]*|CHANGES_REQUESTED)\*\*/)
  return m ? m[1].toUpperCase() : null
}

export function registerReviewCommand(program: Command): void {
  program
    .command('review [target]')
    .description('Adversarial review — dispatches on target: a planning artifact (prd|architecture|backlog…) or code (file path | directory | STORY-ID)')
    .action(async (targetArg?: string) => {
      try {
        const config      = await loadConfig()
        const projectRoot = process.cwd()

        let target = targetArg
        if (!target) {
          const { answer } = await inquirer.prompt<{ answer: string }>([{
            type: 'input',
            name: 'answer',
            message: `What should I review? (artifact: ${ARTIFACTS.join(' | ')}  —  or a file path / STORY-ID)`,
          }])
          target = answer?.trim()
        }
        if (!target) { logger.error('Nothing to review.'); process.exit(1) }

        // ── Resolve target + read inputs FIRST (so bad targets fail before we
        //    ever need an API key) ──────────────────────────────────────────────
        let prompt: string
        let outPath: string
        let relMsg: string

        if (ARTIFACTS.includes(target.toLowerCase())) {
          const name    = target.toLowerCase()
          const dir     = path.join(projectRoot, 'aaid_artifacts', 'planning', name)
          const docPath = path.join(dir, `${name}.md`)
          if (!(await fs.pathExists(docPath))) {
            logger.error(`No ${name} found at aaid_artifacts/planning/${name}/${name}.md`)
            process.exit(1)
          }
          const content = await fs.readFile(docPath, 'utf8')
          const ctxPath = path.join(projectRoot, 'aaid_artifacts', 'project-context.md')
          const context = (await fs.pathExists(ctxPath)) ? await fs.readFile(ctxPath, 'utf8') : null
          prompt  = artifactPrompt(name, content, context, config)
          outPath = path.join(dir, 'review.md')
          relMsg  = `aaid_artifacts/planning/${name}/review.md`
        } else if (/^[A-Za-z]+-\d+$/.test(target)) {
          const storyDir = path.join(projectRoot, 'aaid_artifacts', 'implementation', target)
          let code = ''
          for (const f of ['story.md', 'impl-notes.md']) {
            const p = path.join(storyDir, f)
            if (await fs.pathExists(p)) code += `\n\n### ${f}\n` + await fs.readFile(p, 'utf8')
          }
          if (!code) { logger.error(`No implementation found for ${target}`); process.exit(1) }
          prompt  = codePrompt(`story ${target}`, code, config)
          outPath = path.join(storyDir, 'review.md')
          relMsg  = `aaid_artifacts/implementation/${target}/review.md`
        } else {
          const abs = path.resolve(projectRoot, target)
          if (!(await fs.pathExists(abs))) { logger.error(`Path not found: ${target}`); process.exit(1) }
          let code = ''
          const stat = await fs.stat(abs)
          if (stat.isDirectory()) {
            const files = (await fs.readdir(abs)).filter(f => /\.(ts|tsx|js|jsx|py|java|go|php|rb|rs|cs)$/.test(f)).slice(0, 8)
            for (const f of files) code += `\n\n### ${f}\n` + (await fs.readFile(path.join(abs, f), 'utf8')).slice(0, 6000)
          } else {
            code = await fs.readFile(abs, 'utf8')
          }
          const date = new Date().toISOString().slice(0, 10)
          prompt  = codePrompt(target, code, config)
          outPath = path.join(projectRoot, 'aaid_artifacts', 'reviews', `${date}-code-review.md`)
          relMsg  = path.relative(projectRoot, outPath).replace(/\\/g, '/')
        }

        // ── Run the review (needs the AI client) ──────────────────────────────
        const aiClient = createAIClient(
          config.agents.ai_provider,
          config.agents.model,
          keySourceFrom(config.agents),
          config.agents.base_url
        )
        const spinner = ora('Reviewing…').start()
        const review  = await aiClient.complete(SYSTEM, prompt)
        await fs.ensureDir(path.dirname(outPath))
        await fs.writeFile(outPath, review, 'utf8')
        spinner.succeed(`Review written → ${relMsg}`)
        const v = verdictLine(review)
        if (v) logger.info(`Verdict: ${v}`)
      } catch (err: unknown) {
        logger.error(err instanceof Error ? err.message : String(err))
        process.exit(1)
      }
    })
}
