import path from 'path'
import fs from 'fs-extra'
import { Command } from 'commander'
import inquirer from 'inquirer'
import chalk from 'chalk'
import ora from 'ora'
import { ArtifactManager } from '../../core/artifact-manager.js'
import { StateCoordinator } from '../../core/state-coordinator.js'
import { generateClaudeCommands } from '../../core/command-generator.js'
import { logger } from '../../core/logger.js'
import type { StackType, DesignPattern, AIProvider } from '../../types/config.types.js'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface InitAnswers {
  projectName: string
  stack: StackType
  patterns: DesignPattern[]
  provider: AIProvider
  model: string
  apiKeyEnv: string
  baseUrl: string
}

// ---------------------------------------------------------------------------
// Provider helpers
// ---------------------------------------------------------------------------

function modelChoices(provider: AIProvider): string[] {
  switch (provider) {
    case 'claude':  return ['claude-sonnet-4-6', 'claude-opus-4-8', 'claude-haiku-4-5-20251001', 'claude-sonnet-4-5']
    case 'openai':  return ['gpt-4o', 'gpt-4o-mini', 'o3', 'o3-mini']
    case 'gemini':  return ['gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-2.0-flash']
    default: return []
  }
}

function defaultApiKeyEnv(provider: AIProvider): string {
  switch (provider) {
    case 'claude': return 'ANTHROPIC_API_KEY'
    case 'openai': return 'OPENAI_API_KEY'
    case 'gemini': return 'GOOGLE_API_KEY'
    default: return ''
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function ensureGitignore(projectRoot: string): Promise<void> {
  const gitignorePath = path.join(projectRoot, '.gitignore')
  const entry = '.aaid/state.json'

  if (await fs.pathExists(gitignorePath)) {
    const content = await fs.readFile(gitignorePath, 'utf8')
    if (!content.includes(entry)) {
      await fs.appendFile(gitignorePath, `\n${entry}\n`)
      logger.info(`Added ${entry} to .gitignore`)
    }
  } else {
    await fs.writeFile(gitignorePath, `${entry}\n`)
    logger.info(`Created .gitignore with ${entry}`)
  }
}

function buildConfigYaml(answers: InitAnswers): string {
  const patterns = answers.patterns.map(p => `    - ${p}`).join('\n')
  const apiKeyLine = answers.apiKeyEnv ? `\n  api_key_env: "${answers.apiKeyEnv}"` : ''
  const baseUrlLine = answers.baseUrl ? `\n  base_url: "${answers.baseUrl}"` : ''
  return `project:
  name: "${answers.projectName}"
  stack: "${answers.stack}"
  patterns:
${patterns || '    - clean-architecture'}

agents:
  enabled:
    - pm
    - architect
    - dev
    - qa
    - security
    - reviewer
    - docs
    - devops
  ai_provider: "${answers.provider}"
  model: "${answers.model}"${apiKeyLine}${baseUrlLine}

standards:
  enforce: "strict"
  rules: []

gates:
  maxRetries: 3
  design_review:
    enabled: true
    blocking: true
    require_adr: true
  code_standards:
    enabled: true
    blocking: true
    max_lint_errors: 0
    max_complexity: 10
  test_coverage:
    enabled: true
    blocking: true
    minimum_coverage: 80
    require_unit_tests: true
    require_integration_tests: true
  security_scan:
    enabled: true
    blocking: true
    fail_on:
      - critical
      - high
`
}

function printNextSteps(apiKeyEnv: string): void {
  const box = chalk.bold.cyan
  const cmd = chalk.bold.green
  const slash = chalk.bold.magenta
  const keyHint = apiKeyEnv ? ` (requires ${apiKeyEnv})` : ''

  process.stdout.write('\n')
  process.stdout.write(box('─'.repeat(60)) + '\n')
  process.stdout.write(box('  Next steps') + '\n')
  process.stdout.write(box('─'.repeat(60)) + '\n\n')
  process.stdout.write(`  CLI mode${keyHint}:\n\n`)
  process.stdout.write(`  1. ${cmd('aaid run pm --task requirements')}\n`)
  process.stdout.write(`     Kick off the PM agent to gather requirements.\n\n`)
  process.stdout.write(`  2. ${cmd('aaid run architect')}\n`)
  process.stdout.write(`     Generate the architecture document and ADRs.\n\n`)
  process.stdout.write(`  3. ${cmd('aaid status')}\n`)
  process.stdout.write(`     View your project phase and artifact status.\n\n`)
  process.stdout.write(`  Chat mode (Claude Code / Pro subscription — no API key needed):\n\n`)
  process.stdout.write(`  Planning:  ${slash('/aaid-requirements')}  ${slash('/aaid-brd')}  ${slash('/aaid-prd')}  ${slash('/aaid-backlog')}\n`)
  process.stdout.write(`             ${slash('/aaid-competitor-analysis')}  ${slash('/aaid-gtm')}\n`)
  process.stdout.write(`  Design:    ${slash('/aaid-architecture')}\n`)
  process.stdout.write(`  Dev:       ${slash('/aaid-write-story')}  ${slash('/aaid-dev-story')}\n`)
  process.stdout.write(`  Quality:   ${slash('/aaid-generate-tests')}  ${slash('/aaid-review-code')}  ${slash('/aaid-threat-model')}\n`)
  process.stdout.write(`  Infra:     ${slash('/aaid-devops')}\n`)
  process.stdout.write(`  Docs:      ${slash('/aaid-generate-docs')}\n`)
  process.stdout.write(`  Daily:     ${slash('/aaid-debug')}  ${slash('/aaid-explain-code')}\n\n`)
  process.stdout.write(`  Slash commands live in ${chalk.dim('.claude/commands/')} — type them in Claude Code chat.\n\n`)
  process.stdout.write(box('─'.repeat(60)) + '\n\n')
}

// ---------------------------------------------------------------------------
// Register
// ---------------------------------------------------------------------------

export function registerInitCommand(program: Command): void {
  program
    .command('init')
    .description('Scaffold a new aaid project in the current directory')
    .action(async () => {
      const projectRoot = process.cwd()
      const aaidDir = path.join(projectRoot, '.aaid')

      // ----------------------------------------------------------------
      // 1. Check for existing .aaid/ — offer overwrite prompt
      // ----------------------------------------------------------------
      if (await fs.pathExists(aaidDir)) {
        const { overwrite } = await inquirer.prompt<{ overwrite: boolean }>([
          {
            type: 'confirm',
            name: 'overwrite',
            message: chalk.yellow('.aaid/ already exists. Overwrite?'),
            default: false,
          },
        ])

        if (!overwrite) {
          logger.warn('Init aborted — existing configuration preserved.')
          process.exit(0)
        }
      }

      // ----------------------------------------------------------------
      // 2. Interactive prompts
      // ----------------------------------------------------------------
      const answers = await inquirer.prompt<InitAnswers>([
        {
          type: 'input',
          name: 'projectName',
          message: 'Project name:',
          default: path.basename(projectRoot),
          validate: (v: string) => v.trim().length > 0 || 'Project name is required',
        },
        {
          type: 'list',
          name: 'stack',
          message: 'Primary stack:',
          choices: ['typescript', 'react', 'vue', 'python', 'laravel', 'java'],
          default: 'typescript',
        },
        {
          type: 'checkbox',
          name: 'patterns',
          message: 'Primary design patterns:',
          choices: ['clean-architecture', 'repository', 'event-driven', 'mvc', 'microservices', 'hexagonal', 'cqrs'],
          default: ['clean-architecture'],
        },
        {
          type: 'list',
          name: 'provider',
          message: 'AI provider:',
          choices: [
            { name: 'Claude (Anthropic)', value: 'claude' },
            { name: 'OpenAI', value: 'openai' },
            { name: 'Google Gemini', value: 'gemini' },
            { name: 'OpenAI-compatible (Ollama, Groq, Mistral, Together…)', value: 'openai-compatible' },
          ],
          default: 'claude',
        },
        {
          type: 'list',
          name: 'model',
          message: 'AI model:',
          choices: (a: Partial<InitAnswers>) => modelChoices(a.provider ?? 'claude'),
          default: (a: Partial<InitAnswers>) => modelChoices(a.provider ?? 'claude')[0],
          when: (a: Partial<InitAnswers>) => a.provider !== 'openai-compatible',
        },
        {
          type: 'input',
          name: 'model',
          message: 'Model name (e.g. llama3.2, mistral, qwen2.5-coder, phi-4):',
          default: 'llama3.2',
          when: (a: Partial<InitAnswers>) => a.provider === 'openai-compatible',
        },
        {
          type: 'input',
          name: 'apiKeyEnv',
          message: 'Environment variable for API key:',
          default: (a: Partial<InitAnswers>) => defaultApiKeyEnv(a.provider ?? 'claude'),
          when: (a: Partial<InitAnswers>) => a.provider !== 'openai-compatible',
        },
        {
          type: 'input',
          name: 'apiKeyEnv',
          message: 'Environment variable for API key (leave blank if none needed, e.g. Ollama):',
          default: '',
          when: (a: Partial<InitAnswers>) => a.provider === 'openai-compatible',
        },
        {
          type: 'input',
          name: 'baseUrl',
          message: 'API base URL:',
          default: 'http://localhost:11434/v1',
          when: (a: Partial<InitAnswers>) => a.provider === 'openai-compatible',
        },
      ])

      // ----------------------------------------------------------------
      // 3. Create .aaid/ directory
      // ----------------------------------------------------------------
      const spinner = ora('Initialising project…').start()

      try {
        await fs.ensureDir(aaidDir)
        spinner.succeed('.aaid/ directory ready')

        // ----------------------------------------------------------------
        // 4. Copy templates to .aaid/
        // ----------------------------------------------------------------
        spinner.start('Copying templates…')
        // __dirname is available in CommonJS (module: "commonjs" in tsconfig)
        const templatesRoot = path.resolve(__dirname, '../../templates')

        if (await fs.pathExists(templatesRoot)) {
          await fs.copy(templatesRoot, aaidDir, { overwrite: true })
          spinner.succeed('Templates copied')
        } else {
          spinner.warn('Templates directory not found — skipping template copy')
        }

        // ----------------------------------------------------------------
        // 5. Write aaid.config.yaml
        // ----------------------------------------------------------------
        spinner.start('Writing aaid.config.yaml…')
        const configPath = path.join(projectRoot, 'aaid.config.yaml')
        await fs.writeFile(configPath, buildConfigYaml(answers), 'utf8')
        spinner.succeed('aaid.config.yaml written')

        // ----------------------------------------------------------------
        // 6. Create aaid_artifacts/ structure
        // ----------------------------------------------------------------
        spinner.start('Creating aaid_artifacts/ structure…')
        const artifactManager = new ArtifactManager(projectRoot)
        await artifactManager.ensureStructure()
        spinner.succeed('aaid_artifacts/ structure created')

        // ----------------------------------------------------------------
        // 7. Initialise empty state.json via StateCoordinator
        // ----------------------------------------------------------------
        spinner.start('Initialising state.json…')
        const coordinator = new StateCoordinator(projectRoot)
        await coordinator.load()  // materialises emptyState() on first load
        await coordinator.save(coordinator.getState()!)
        spinner.succeed('state.json initialised')

        // ----------------------------------------------------------------
        // 8. Add .aaid/state.json to .gitignore
        // ----------------------------------------------------------------
        spinner.start('Updating .gitignore…')
        await ensureGitignore(projectRoot)
        spinner.succeed('.gitignore updated')

        // ----------------------------------------------------------------
        // 9. Generate .claude/commands/ slash commands
        // ----------------------------------------------------------------
        spinner.start('Generating Claude slash commands…')
        const written = await generateClaudeCommands(projectRoot, {
          projectName: answers.projectName,
          stack: answers.stack,
          patterns: answers.patterns,
        })
        spinner.succeed(`Generated ${written.length} Claude slash commands in .claude/commands/`)

        // ----------------------------------------------------------------
        // Done
        // ----------------------------------------------------------------
        process.stdout.write(
          '\n' +
          chalk.bold.green('  ✓  Project initialised: ') +
          chalk.bold(answers.projectName) +
          chalk.dim(` (${answers.stack})`) +
          '\n'
        )

        printNextSteps(answers.apiKeyEnv)
      } catch (err: unknown) {
        spinner.fail('Initialisation failed')
        logger.error(err instanceof Error ? err.message : String(err))
        process.exit(1)
      }
    })
}
