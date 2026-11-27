import { Command } from 'commander'
import ora from 'ora'
import path from 'path'
import fs from 'fs-extra'
import { loadConfig } from '../../core/config-loader.js'
import { StateCoordinator } from '../../core/state-coordinator.js'
import { createAIClient, keySourceFrom } from '../../core/ai-client.js'
import { logger } from '../../core/logger.js'
import { printWorkflowHint } from '../../core/next-steps.js'
import { stackLabel } from '../../types/config.types.js'

const SYSTEM =
  'You are a meticulous QA lead. You write executable, acceptance-criteria-traceable test plans. Every acceptance criterion must map to at least one test case; flag any that do not.'

export function registerTestPlanCommand(program: Command): void {
  program
    .command('test-plan <storyId>')
    .description('Generate an AC-traceable test plan (manual cases + automation notes) for a story → implementation/<STORY-ID>/test-plan.md')
    .action(async (storyId: string) => {
      try {
        const config      = await loadConfig()
        const projectRoot = process.cwd()

        // Resolve the story from state.json, falling back to the story.md projection.
        const coordinator = new StateCoordinator(projectRoot)
        const state = await coordinator.load()
        const story = state.tracking.stories.find(s => s.id === storyId)

        let storyText: string
        if (story) {
          const acs = (story.acceptanceCriteria ?? []).map((a, i) => `AC-${i + 1}: ${a}`).join('\n') || '(none specified)'
          storyText = `# ${story.id}: ${story.title}\nAs a ${story.asA}\nI want ${story.iWant}\nso that ${story.soThat}\n\nAcceptance criteria:\n${acs}`
        } else {
          const storyMd = path.join(projectRoot, 'aaid_artifacts', 'implementation', storyId, 'story.md')
          if (!(await fs.pathExists(storyMd))) {
            logger.error(`Story ${storyId} not found in state.json or at aaid_artifacts/implementation/${storyId}/story.md`)
            process.exit(1)
          }
          storyText = await fs.readFile(storyMd, 'utf8')
        }

        const ctxPath = path.join(projectRoot, 'aaid_artifacts', 'project-context.md')
        const context = (await fs.pathExists(ctxPath)) ? await fs.readFile(ctxPath, 'utf8') : null

        const prompt = `Write a test plan for this story in ${config.project.name} (${stackLabel(config)}).
${context ? `\n## Project context\n${context}\n` : ''}
## Story
${storyText}

## Output (markdown, in this order)
1. **Test cases** — TC-1, TC-2, …; each with: title, type (happy | negative | edge | boundary | security | regression), priority (P1/P2/P3), preconditions, numbered Given/When/Then steps, and an observable expected result. Cover the happy path for every AC, invalid/failure inputs, boundary values, permission/ownership checks, and any irreversible or data-affecting action.
2. **Traceability table** — every acceptance criterion → the covering TC(s). Flag any AC with no covering test case as a gap.
3. **Automation notes** — per case/group: test level (unit / integration / E2E) and fixtures/mocks needed.
4. **Automation status** — end with this exact placeholder section:
   "## Automation status\n_Maintained by /aaid-automate — updated when test cases are automated. Do not edit by hand._"
Output only the document.`

        const aiClient = createAIClient(
          config.agents.ai_provider,
          config.agents.model,
          keySourceFrom(config.agents),
          config.agents.base_url
        )
        const spinner = ora(`Generating test plan for ${storyId}…`).start()
        const plan = await aiClient.complete(SYSTEM, prompt)

        const outPath = path.join(projectRoot, 'aaid_artifacts', 'implementation', storyId, 'test-plan.md')
        await fs.ensureDir(path.dirname(outPath))
        await fs.writeFile(outPath, plan, 'utf8')
        spinner.succeed(`Test plan written → aaid_artifacts/implementation/${storyId}/test-plan.md`)
        printWorkflowHint('test-plan', { storyId })
      } catch (err: unknown) {
        logger.error(err instanceof Error ? err.message : String(err))
        process.exit(1)
      }
    })
}
