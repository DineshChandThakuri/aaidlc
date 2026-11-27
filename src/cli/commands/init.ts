import path from 'path'
import fs from 'fs-extra'
import yaml from 'js-yaml'
import { Command } from 'commander'
import inquirer from 'inquirer'
import chalk from 'chalk'
import ora from 'ora'
import { ArtifactManager } from '../../core/artifact-manager.js'
import { StateCoordinator } from '../../core/state-coordinator.js'
import { generateClaudeCommands, generateCopilotCommands } from '../../core/command-generator.js'
import { writeLiveContext } from '../../core/context-writer.js'
import { loadConfig } from '../../core/config-loader.js'
import { setEnvVarHint, validateApiKeyEnv, cloudSyncWarning } from '../../core/api-key.js'
import { installAttributionHook } from '../../core/attribution-hook.js'
import { installAgentHook } from '../../core/agent-hook.js'
import { LEDGER_GITIGNORE } from '../../core/agent-writes.js'
import { logger } from '../../core/logger.js'
import type { LanguageType, FrameworkType, DesignPattern, AIProvider, WorkspaceApp } from '../../types/config.types.js'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface InitAnswers {
  projectName: string
  language?: LanguageType   // undefined in workspace mode
  framework?: FrameworkType // undefined in workspace mode
  patterns: DesignPattern[]
  provider: AIProvider
  model: string
  apiKeyEnv: string
  baseUrl: string
  installHook: boolean
}

// ---------------------------------------------------------------------------
// Framework choices
// ---------------------------------------------------------------------------

const FRAMEWORK_CHOICES: Record<LanguageType, Array<{ name: string; value: FrameworkType }>> = {
  typescript: [
    { name: 'React',      value: 'react'    },
    { name: 'Next.js',    value: 'nextjs'   },
    { name: 'Vue',        value: 'vue'      },
    { name: 'Nuxt',       value: 'nuxt'     },
    { name: 'Angular',    value: 'angular'  },
    { name: 'Svelte',     value: 'svelte'   },
    { name: 'NestJS',     value: 'nestjs'   },
    { name: 'Express',    value: 'express'  },
    { name: 'Fastify',    value: 'fastify'  },
    { name: 'None / plain TypeScript', value: 'none' },
  ],
  python: [
    { name: 'Django',     value: 'django'   },
    { name: 'FastAPI',    value: 'fastapi'  },
    { name: 'Flask',      value: 'flask'    },
    { name: 'None / plain Python', value: 'none' },
  ],
  java: [
    { name: 'Spring Boot', value: 'spring-boot' },
    { name: 'Quarkus',     value: 'quarkus'     },
    { name: 'None / plain Java', value: 'none'  },
  ],
  php: [
    { name: 'Laravel',     value: 'laravel'  },
    { name: 'Symfony',     value: 'symfony'  },
    { name: 'None / plain PHP', value: 'none' },
  ],
  go: [
    { name: 'Gin',         value: 'gin'      },
    { name: 'Echo',        value: 'echo'     },
    { name: 'Fiber',       value: 'fiber'    },
    { name: 'None / plain Go', value: 'none' },
  ],
  csharp: [
    { name: 'ASP.NET Core (MVC / Web API)', value: 'aspnet-core'   },
    { name: 'Minimal API',                  value: 'minimal-api'   },
    { name: 'Blazor Server',               value: 'blazor-server'  },
    { name: 'Blazor WebAssembly',          value: 'blazor-wasm'    },
    { name: 'gRPC Service',                value: 'grpc'           },
    { name: 'MAUI (Mobile / Desktop)',     value: 'maui'           },
    { name: 'WPF',                         value: 'wpf'            },
    { name: 'Console / Class Library',     value: 'none'           },
  ],
  ruby: [
    { name: 'Rails',       value: 'rails'    },
    { name: 'None / plain Ruby', value: 'none' },
  ],
  rust: [
    { name: 'Axum',        value: 'axum'     },
    { name: 'Actix',       value: 'actix'    },
    { name: 'None / plain Rust', value: 'none' },
  ],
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
// Workspace wizard
// ---------------------------------------------------------------------------

const LANGUAGE_CHOICES = [
  { name: 'TypeScript', value: 'typescript' as LanguageType },
  { name: 'Python',     value: 'python'     as LanguageType },
  { name: 'Java',       value: 'java'       as LanguageType },
  { name: 'PHP',        value: 'php'        as LanguageType },
  { name: 'Go',         value: 'go'         as LanguageType },
  { name: 'C#',         value: 'csharp'     as LanguageType },
  { name: 'Ruby',       value: 'ruby'       as LanguageType },
  { name: 'Rust',       value: 'rust'       as LanguageType },
]

async function collectApps(): Promise<WorkspaceApp[]> {
  const apps: WorkspaceApp[] = []
  let addAnother = true

  while (addAnother) {
    const idx = apps.length + 1
    process.stdout.write(chalk.dim(`\n  — App / service #${idx} —\n`))

    const { name, appPath, language } = await inquirer.prompt<{ name: string; appPath: string; language: LanguageType }>([
      {
        type: 'input',
        name: 'name',
        message: 'App name (e.g. frontend, auth-service, api):',
        validate: (v: string) => {
          if (!v.trim()) return 'Name is required'
          if (apps.some(a => a.name === v.trim())) return 'An app with that name already exists'
          return true
        },
      },
      {
        type: 'input',
        name: 'appPath',
        message: 'Relative path from workspace root (e.g. ./frontend, ./apps/web):',
        default: `./${idx === 1 ? 'frontend' : 'service-' + idx}`,
        validate: (v: string) => v.trim().startsWith('./') || 'Path must start with ./',
      },
      {
        type: 'list',
        name: 'language',
        message: 'Language:',
        choices: LANGUAGE_CHOICES,
        default: 'typescript',
      },
    ])

    const { framework } = await inquirer.prompt<{ framework: FrameworkType }>([
      {
        type: 'list',
        name: 'framework',
        message: 'Framework:',
        choices: FRAMEWORK_CHOICES[language],
        default: FRAMEWORK_CHOICES[language][0].value,
      },
    ])

    apps.push({ name: name.trim(), path: appPath.trim(), language, framework })

    const { more } = await inquirer.prompt<{ more: boolean }>([
      {
        type: 'confirm',
        name: 'more',
        message: 'Add another app/service?',
        default: true,
      },
    ])
    addAnother = more
  }

  return apps
}

function buildWorkspaceConfigYaml(answers: InitAnswers, apps: WorkspaceApp[]): string {
  const appsYaml = apps
    .map(a => [
      `  - name: "${a.name}"`,
      `    path: "${a.path}"`,
      `    language: "${a.language}"`,
      `    framework: "${a.framework}"`,
    ].join('\n'))
    .join('\n')

  const patterns = answers.patterns.map(p => `    - ${p}`).join('\n')
  // Emitted with a comment: this is the one field where pasting the key instead of
  // a variable name would put a live credential into a tracked file.
  const apiKeyLine = answers.apiKeyEnv
    ? `\n  # NAME of the env var holding your API key — never the key itself.` +
      `\n  # Alternative: api_key_command: "op read op://Vault/key" (secret manager).` +
      `\n  api_key_env: "${answers.apiKeyEnv}"`
    : ''
  const baseUrlLine = answers.baseUrl ? `\n  base_url: "${answers.baseUrl}"` : ''

  return `workspace: true
apps:
${appsYaml}

project:
  name: "${answers.projectName}"
  patterns:
${patterns || '    - clean-architecture'}

agents:
  enabled:
    - pm
    - designer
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
  ux_review:
    enabled: true
    blocking: true
    require_accessibility: true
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

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function buildHookContent(apps?: WorkspaceApp[]): string {
  const header = [
    '#!/bin/sh',
    '# aaid pre-commit: scan staged files only (fast incremental check)',
    '# Git hooks run in a minimal shell — npm global bin may not be in PATH.',
    '# On Windows, npm config get prefix returns a Windows-style path (backslashes).',
    '# cygpath (built into Git Bash) converts it to a POSIX path that sh can use.',
    'NPM_PREFIX_RAW="$(npm config get prefix 2>/dev/null)"',
    'if command -v cygpath >/dev/null 2>&1; then',
    '  NPM_BIN="$(cygpath -u "$NPM_PREFIX_RAW")/bin"',
    'else',
    '  NPM_BIN="$NPM_PREFIX_RAW/bin"',
    'fi',
    'export PATH="$NPM_BIN:$PATH"',
    '',
    '# Run EVERY gate — never short-circuit, so a lint failure can never hide a',
    '# security finding. Accumulate failures and block the commit if any failed.',
    'FAILED=0',
    'run_gates() {',
    '  AAID_ARGS="$1"',
    '  if command -v aaid >/dev/null 2>&1; then',
    '    # shellcheck disable=SC2086',
    '    aaid gate run code-standards --staged $AAID_ARGS || FAILED=1',
    '    # shellcheck disable=SC2086',
    '    aaid gate run security-scan --staged $AAID_ARGS || FAILED=1',
    '  else',
    '    echo "[aaid] aaid not found — running via npx (slower). Install globally: npm install -g aaidlc"',
    '    # shellcheck disable=SC2086',
    '    npx --yes aaidlc gate run code-standards --staged $AAID_ARGS || FAILED=1',
    '    # shellcheck disable=SC2086',
    '    npx --yes aaidlc gate run security-scan --staged $AAID_ARGS || FAILED=1',
    '  fi',
    '}',
    '',
  ]

  if (!apps || apps.length === 0) {
    // Single-app hook
    return [
      ...header,
      'run_gates ""',
      'exit "$FAILED"',
      '',
    ].join('\n')
  }

  // Workspace hook: route staged files to the correct app's gates
  const appChecks = apps.flatMap(app => {
    // Normalise path: strip leading "./" for grep matching
    const normalised = app.path.replace(/^\.\//, '')
    return [
      `# ${app.name} (${app.language})`,
      `if git diff --cached --name-only | grep -q "^${normalised}/"; then`,
      `  run_gates "--app ${app.name}"`,
      `fi`,
      '',
    ]
  })

  return [
    ...header,
    ...appChecks,
    'exit "$FAILED"',
    '',
  ].join('\n')
}

function buildPerAppHookContent(appName: string): string {
  return [
    '#!/bin/sh',
    `# aaid pre-commit hook — ${appName} (polyrepo workspace)`,
    '# Git hooks run in a minimal shell — npm global bin may not be in PATH.',
    'NPM_PREFIX_RAW="$(npm config get prefix 2>/dev/null)"',
    'if command -v cygpath >/dev/null 2>&1; then',
    '  NPM_BIN="$(cygpath -u "$NPM_PREFIX_RAW")/bin"',
    'else',
    '  NPM_BIN="$NPM_PREFIX_RAW/bin"',
    'fi',
    'export PATH="$NPM_BIN:$PATH"',
    '',
    '# Run from THIS repo\'s root so staged files resolve correctly. Do NOT cd up',
    '# to the workspace — in a polyrepo the workspace root is not a git repo, so',
    '# git commands would fail and gates would silently pass. aaid.config.yaml is',
    '# discovered by searching upward from here.',
    'cd "$(git rev-parse --show-toplevel)" || exit 0',
    '',
    '# Run EVERY gate — never short-circuit, so a lint failure can never hide a',
    '# security finding. Block the commit if any gate failed.',
    'FAILED=0',
    'if command -v aaid >/dev/null 2>&1; then',
    `  aaid gate run code-standards --staged --app ${appName} || FAILED=1`,
    `  aaid gate run security-scan --staged --app ${appName} || FAILED=1`,
    'else',
    `  echo "[aaid] aaid not found — running via npx (slower). Install globally: npm install -g aaidlc"`,
    `  npx --yes aaidlc gate run code-standards --staged --app ${appName} || FAILED=1`,
    `  npx --yes aaidlc gate run security-scan --staged --app ${appName} || FAILED=1`,
    'fi',
    'exit "$FAILED"',
    '',
  ].join('\n')
}

async function installPreCommitHook(projectRoot: string, apps?: WorkspaceApp[]): Promise<number> {
  const gitDir = path.join(projectRoot, '.git')

  // Monorepo: single .git at workspace root
  if (await fs.pathExists(gitDir)) {
    const hooksDir = path.join(gitDir, 'hooks')
    await fs.ensureDir(hooksDir)
    const hookPath = path.join(hooksDir, 'pre-commit')
    await fs.outputFile(hookPath, buildHookContent(apps), { mode: 0o755 })
    return 1
  }

  // Polyrepo: each app has its own .git — install a targeted hook per service
  if (apps && apps.length > 0) {
    let count = 0
    for (const app of apps) {
      const appRoot = path.resolve(projectRoot, app.path)
      const appGitDir = path.join(appRoot, '.git')
      if (!(await fs.pathExists(appGitDir))) continue
      const hooksDir = path.join(appGitDir, 'hooks')
      await fs.ensureDir(hooksDir)
      const hookPath = path.join(hooksDir, 'pre-commit')
      await fs.outputFile(hookPath, buildPerAppHookContent(app.name), { mode: 0o755 })
      count++
    }
    return count
  }

  return 0
}

async function ensureGitignore(projectRoot: string): Promise<void> {
  const gitignorePath = path.join(projectRoot, '.gitignore')
  // `.env` is listed even though aaid never creates one — a developer who writes
  // it by hand should be covered before their next commit, not after.
  const entries = [
    '.aaid/state.json',
    // Local evidence for chat-mode attribution, like state.json. The commit
    // trailer is the durable record; this is only the input to it.
    LEDGER_GITIGNORE,
    '.env',
    '.env.*',
  ]

  const existing = (await fs.pathExists(gitignorePath))
    ? await fs.readFile(gitignorePath, 'utf8')
    : null

  const present = new Set((existing ?? '').split(/\r?\n/).map(l => l.trim()))
  const missing = entries.filter(e => !present.has(e))
  if (missing.length === 0) return

  if (existing === null) {
    await fs.writeFile(gitignorePath, `${missing.join('\n')}\n`)
    logger.info(`Created .gitignore with ${missing.join(', ')}`)
    return
  }

  const separator = existing.endsWith('\n') || existing === '' ? '' : '\n'
  await fs.appendFile(gitignorePath, `${separator}${missing.join('\n')}\n`)
  logger.info(`Added ${missing.join(', ')} to .gitignore`)
}

function buildConfigYaml(answers: InitAnswers): string {
  const patterns = answers.patterns.map(p => `    - ${p}`).join('\n')
  // Emitted with a comment: this is the one field where pasting the key instead of
  // a variable name would put a live credential into a tracked file.
  const apiKeyLine = answers.apiKeyEnv
    ? `\n  # NAME of the env var holding your API key — never the key itself.` +
      `\n  # Alternative: api_key_command: "op read op://Vault/key" (secret manager).` +
      `\n  api_key_env: "${answers.apiKeyEnv}"`
    : ''
  const baseUrlLine = answers.baseUrl ? `\n  base_url: "${answers.baseUrl}"` : ''
  return `project:
  name: "${answers.projectName}"
  language: "${answers.language}"
  framework: "${answers.framework}"
  patterns:
${patterns || '    - clean-architecture'}

agents:
  enabled:
    - pm
    - designer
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
  ux_review:
    enabled: true
    blocking: true
    require_accessibility: true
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

function printApiKeySetup(apiKeyEnv: string, provider: AIProvider, projectRoot: string): void {
  if (!apiKeyEnv) return

  const box = chalk.bold.cyan
  const cmd = chalk.bold.green
  const warn = chalk.bold.yellow

  process.stdout.write('\n')
  process.stdout.write(box('─'.repeat(60)) + '\n')
  process.stdout.write(box('  Where to put your API key') + '\n')
  process.stdout.write(box('─'.repeat(60)) + '\n\n')
  process.stdout.write(
    `  ${chalk.dim(`aaid.config.yaml records only the variable NAME (${apiKeyEnv}).`)}\n` +
    `  ${chalk.dim('The key itself is read at run time and never written to disk by aaid.')}\n\n`
  )
  process.stdout.write(`  ${chalk.bold('Option 1')} — environment variable (recommended):\n\n`)
  process.stdout.write(`    ${cmd(setEnvVarHint(apiKeyEnv))}\n\n`)
  process.stdout.write(
    `    ${chalk.dim('Reopen your terminal afterwards. For the current session only:')}\n` +
    `    ${chalk.dim(process.platform === 'win32'
      ? `$env:${apiKeyEnv} = '<your-key>'`
      : `export ${apiKeyEnv}='<your-key>'`)}\n\n`
  )
  process.stdout.write(`  ${chalk.bold('Option 2')} — secret manager, nothing on disk:\n\n`)
  process.stdout.write(`    ${chalk.dim('in aaid.config.yaml under agents:')}\n`)
  process.stdout.write(`    ${cmd(`api_key_command: "op read op://Vault/${provider}/credential"`)}\n\n`)
  process.stdout.write(
    `    ${chalk.dim('Any command that prints the key works — 1Password, Vault,')}\n` +
    `    ${chalk.dim('az keyvault, aws secretsmanager, gcloud secrets.')}\n\n`
  )
  process.stdout.write(`  ${chalk.bold('Option 3')} — ${apiKeyEnv}=<key> in a .env beside aaid.config.yaml.\n`)
  process.stdout.write(`    ${chalk.dim('Already gitignored. aaid reads it but never creates or writes it.')}\n\n`)

  const cloudWarning = cloudSyncWarning(projectRoot)
  if (cloudWarning) {
    process.stdout.write(`  ${warn('⚠')} ${warn(cloudWarning)}\n`)
    process.stdout.write(`    ${chalk.dim('Prefer option 1 or 2 here.')}\n\n`)
  }
}

function printNextSteps(apiKeyEnv: string): void {
  const box = chalk.bold.cyan
  const cmd = chalk.bold.green
  const slash = chalk.bold.magenta
  const keyHint = apiKeyEnv ? ` (needs ${apiKeyEnv} — see above)` : ''

  process.stdout.write('\n')
  process.stdout.write(box('─'.repeat(60)) + '\n')
  process.stdout.write(box('  Next steps') + '\n')
  process.stdout.write(box('─'.repeat(60)) + '\n\n')
  process.stdout.write(`  CLI mode${keyHint}:\n\n`)
  process.stdout.write(`  1. ${cmd('aaid run pm --task requirements')}\n`)
  process.stdout.write(`     Kick off the PM agent to gather requirements.\n\n`)
  process.stdout.write(`  2. ${cmd('aaid run designer')}\n`)
  process.stdout.write(`     Produce the UX/UI design spec (screens, states, design system, a11y).\n\n`)
  process.stdout.write(`  3. ${cmd('aaid run architect')}\n`)
  process.stdout.write(`     Generate the architecture document and ADRs.\n\n`)
  process.stdout.write(`  4. ${cmd('aaid status')}\n`)
  process.stdout.write(`     View your project phase and artifact status.\n\n`)
  process.stdout.write(`  Chat mode (Claude Code / Pro subscription — no API key needed):\n\n`)
  process.stdout.write(`  Planning:  ${slash('/aaid-requirements')}  ${slash('/aaid-brd')}  ${slash('/aaid-prd')}  ${slash('/aaid-backlog')}\n`)
  process.stdout.write(`             ${slash('/aaid-competitor-analysis')}  ${slash('/aaid-gtm')}\n`)
  process.stdout.write(`  Design:    ${slash('/aaid-design')}  ${slash('/aaid-architecture')}\n`)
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
    .option('--hook-only', 'Install the git pre-commit hook in the current repo without running full init (useful for legacy repos in a workspace)')
    .option('--add-service', 'Add a new app/service to an existing workspace config')
    .option('--copilot', 'Generate GitHub Copilot prompt files (.github/prompts/) for the current project')
    .action(async (opts: { hookOnly?: boolean; addService?: boolean; copilot?: boolean }) => {
      const projectRoot = process.cwd()

      // ----------------------------------------------------------------
      // --hook-only: install pre-commit hook and exit
      // ----------------------------------------------------------------
      if (opts.hookOnly) {
        const spinner = ora('Installing pre-commit hook…').start()
        // Try to load workspace apps from config if present
        let hookApps: WorkspaceApp[] | undefined
        try {
          const { loadConfig } = await import('../../core/config-loader.js')
          const cfg = await loadConfig(projectRoot)
          if (cfg.workspace && cfg.apps) hookApps = cfg.apps
        } catch {
          // no config found — single-app hook
        }
        const installed = await installPreCommitHook(projectRoot, hookApps)
        if (installed > 0) {
          const desc = hookApps
            ? installed > 1
              ? `Pre-commit hook installed in ${installed} service repos (polyrepo workspace)`
              : `Pre-commit hook installed (workspace-aware, ${hookApps.length} app${hookApps.length !== 1 ? 's' : ''})`
            : 'Pre-commit hook installed (.git/hooks/pre-commit)'
          spinner.succeed(desc)

          // Attribution rides along with the consent just given for hooks.
          // Automatic stamping is what keeps coverage complete — a metric that
          // only counts commits made through `aaid commit` is a wrong
          // percentage, not a partial one.
          const attributionHooks = await installAttributionHook(projectRoot, hookApps)
          if (attributionHooks > 0) {
            spinner.succeed(
              attributionHooks > 1
                ? `Commit attribution installed in ${attributionHooks} service repos`
                : 'Commit attribution installed (.git/hooks/prepare-commit-msg)'
            )
          }
          process.stdout.write(
            chalk.dim('  Tip: commit any change in this repo to trigger the hook.\n')
          )
        } else {
          spinner.fail('No .git directory found — is this a git repository?')
          process.exit(1)
        }
        return
      }

      // ----------------------------------------------------------------
      // --copilot: generate GitHub Copilot prompt files
      // ----------------------------------------------------------------
      if (opts.copilot) {
        const configPath = path.join(projectRoot, 'aaid.config.yaml')
        if (!(await fs.pathExists(configPath))) {
          logger.error('aaid.config.yaml not found. Run `aaid init` first.')
          process.exit(1)
        }
        const spinner = ora('Generating Copilot prompt files…').start()
        try {
          const { loadConfig } = await import('../../core/config-loader.js')
          const cfg = await loadConfig(projectRoot)
          const allApps: WorkspaceApp[] | undefined = cfg.workspace && cfg.apps ? cfg.apps : undefined
          const written = await generateCopilotCommands(projectRoot, {
            projectName: cfg.project?.name ?? path.basename(projectRoot),
            stack: allApps ? `${allApps[0].language} (${allApps[0].framework})` : `${cfg.project?.language ?? 'typescript'} (${cfg.project?.framework ?? ''})`,
            patterns: Array.isArray(cfg.project?.patterns) ? cfg.project.patterns : [],
            apps: allApps,
          })
          spinner.succeed(`Generated ${written.length} Copilot prompts in .github/prompts/ + .github/copilot-instructions.md`)
          process.stdout.write(chalk.dim(`  Use #aaid-requirements, #aaid-dev-story etc. in GitHub Copilot Chat.\n`))
          process.stdout.write(chalk.dim(`  Include #file:.aaid/state.json to bring sprint context into chat.\n`))
        } catch (err) {
          spinner.fail(`Failed to generate Copilot files: ${err instanceof Error ? err.message : String(err)}`)
          process.exit(1)
        }
        return
      }

      // ----------------------------------------------------------------
      // --add-service: append an app to an existing workspace config
      // ----------------------------------------------------------------
      if (opts.addService) {
        const configPath = path.join(projectRoot, 'aaid.config.yaml')
        if (!(await fs.pathExists(configPath))) {
          logger.error('aaid.config.yaml not found. Run `aaid init` first.')
          process.exit(1)
        }
        const raw = await fs.readFile(configPath, 'utf8')
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const config = yaml.load(raw) as any
        if (!config.workspace) {
          logger.error('This project is not in workspace mode. Add `workspace: true` and `apps:` to aaid.config.yaml first, or run `aaid init` again.')
          process.exit(1)
        }
        if (!Array.isArray(config.apps)) config.apps = []

        process.stdout.write(chalk.bold.cyan('\n  Add a new app/service to this workspace\n\n'))
        const existingNames = (config.apps as WorkspaceApp[]).map((a: WorkspaceApp) => a.name)
        const { name, appPath, language } = await inquirer.prompt<{ name: string; appPath: string; language: LanguageType }>([
          {
            type: 'input',
            name: 'name',
            message: 'App name:',
            validate: (v: string) => {
              if (!v.trim()) return 'Name is required'
              if (existingNames.includes(v.trim())) return `"${v.trim()}" already exists in this workspace`
              return true
            },
          },
          {
            type: 'input',
            name: 'appPath',
            message: 'Relative path from workspace root (e.g. ./apps/billing):',
            validate: (v: string) => v.trim().startsWith('./') || 'Path must start with ./',
          },
          {
            type: 'list',
            name: 'language',
            message: 'Language:',
            choices: LANGUAGE_CHOICES,
            default: 'typescript',
          },
        ])
        const { framework } = await inquirer.prompt<{ framework: FrameworkType }>([
          {
            type: 'list',
            name: 'framework',
            message: 'Framework:',
            choices: FRAMEWORK_CHOICES[language],
            default: FRAMEWORK_CHOICES[language][0].value,
          },
        ])

        const newApp: WorkspaceApp = { name: name.trim(), path: appPath.trim(), language, framework }
        config.apps.push(newApp)
        await fs.writeFile(configPath, yaml.dump(config, { lineWidth: -1 }), 'utf8')

        const spinner = ora({ color: 'cyan' }).start()

        // Create aaid_artifacts/ structure inside the new app directory
        spinner.start(`Creating aaid_artifacts/ in ${newApp.path}…`)
        const appRoot = path.resolve(projectRoot, newApp.path)
        await new ArtifactManager(appRoot).ensureStructure()
        spinner.succeed(`aaid_artifacts/ created in ${newApp.path}`)

        // Regenerate slash commands for the full updated workspace
        spinner.start('Regenerating Claude slash commands for updated workspace…')
        const allApps: WorkspaceApp[] = config.apps as WorkspaceApp[]
        const primaryStack = allApps[0].language
        const patterns: string[] = Array.isArray(config.project?.patterns) ? config.project.patterns : []
        const written = await generateClaudeCommands(projectRoot, {
          projectName: config.project?.name ?? projectRoot,
          stack: primaryStack,
          patterns,
          apps: allApps,
        })
        spinner.succeed(`Regenerated ${written.length} Claude slash commands in .claude/commands/`)

        process.stdout.write(
          '\n' +
          chalk.bold.green(`  ✓  Added "${newApp.name}" (${newApp.language}/${newApp.framework}) at ${newApp.path}\n`) +
          chalk.dim('  aaid_artifacts/ created and slash commands updated — ready to use.\n\n')
        )
        return
      }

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

      // Ask workspace question first so we can skip language/framework for workspace mode
      const { isWorkspaceMode } = await inquirer.prompt<{ isWorkspaceMode: boolean }>([
        {
          type: 'confirm',
          name: 'isWorkspaceMode',
          message: 'Is this a workspace with multiple services? (one product, multiple apps or microservices)',
          default: false,
        },
      ])

      let workspaceApps: WorkspaceApp[] = []
      if (isWorkspaceMode) {
        process.stdout.write(chalk.dim('\n  Define each app/service in this workspace:\n'))
        workspaceApps = await collectApps()
      }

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
          name: 'language',
          message: 'Primary language:',
          choices: LANGUAGE_CHOICES,
          default: 'typescript',
          when: !isWorkspaceMode,
        },
        {
          type: 'list',
          name: 'framework',
          message: 'Framework:',
          choices: (a: Partial<InitAnswers>) => FRAMEWORK_CHOICES[a.language ?? 'typescript'],
          default: (a: Partial<InitAnswers>) => FRAMEWORK_CHOICES[a.language ?? 'typescript'][0].value,
          when: !isWorkspaceMode,
        },
        {
          type: 'checkbox',
          name: 'patterns',
          message: isWorkspaceMode ? 'Workspace-level design patterns:' : 'Primary design patterns:',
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
          message:
            'Name of the environment variable holding your API key (the NAME, not the key):',
          default: (a: Partial<InitAnswers>) => defaultApiKeyEnv(a.provider ?? 'claude'),
          when: (a: Partial<InitAnswers>) => a.provider !== 'openai-compatible',
          validate: validateApiKeyEnv,
        },
        {
          type: 'input',
          name: 'apiKeyEnv',
          message:
            'Name of the environment variable holding your API key (the NAME, not the key — blank for Ollama):',
          default: '',
          when: (a: Partial<InitAnswers>) => a.provider === 'openai-compatible',
          validate: validateApiKeyEnv,
        },
        {
          type: 'input',
          name: 'baseUrl',
          message: 'API base URL:',
          default: 'http://localhost:11434/v1',
          when: (a: Partial<InitAnswers>) => a.provider === 'openai-compatible',
        },
        {
          type: 'confirm',
          name: 'installHook',
          message: 'Install git pre-commit hook? (runs code-standards + security-scan on staged files before each commit)',
          default: true,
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
        const configContent = isWorkspaceMode
          ? buildWorkspaceConfigYaml(answers, workspaceApps)
          : buildConfigYaml(answers)
        await fs.writeFile(configPath, configContent, 'utf8')
        spinner.succeed('aaid.config.yaml written')

        // ----------------------------------------------------------------
        // 6. Create aaid_artifacts/ structure
        // ----------------------------------------------------------------
        spinner.start('Creating aaid_artifacts/ structure…')
        const artifactManager = new ArtifactManager(projectRoot)
        await artifactManager.ensureStructure()
        await artifactManager.writeDefaultTemplate()
        if (isWorkspaceMode && workspaceApps.length > 0) {
          for (const app of workspaceApps) {
            const appRoot = path.resolve(projectRoot, app.path)
            await new ArtifactManager(appRoot).ensureStructure()
          }
        }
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
        // 9. Install pre-commit hook (optional)
        // ----------------------------------------------------------------
        if (answers.installHook) {
          spinner.start('Installing pre-commit hook…')
          const installed = await installPreCommitHook(
            projectRoot,
            isWorkspaceMode ? workspaceApps : undefined,
          )
          if (installed > 0) {
            const hookDesc = isWorkspaceMode
              ? installed > 1
                ? `Pre-commit hook installed in ${installed} service repos (polyrepo workspace)`
                : `Pre-commit hook installed (workspace-aware — routes per app)`
              : `Pre-commit hook installed (.git/hooks/pre-commit)`
            spinner.succeed(hookDesc)

            const attributionHooks = await installAttributionHook(
              projectRoot,
              isWorkspaceMode ? workspaceApps : undefined,
            )
            if (attributionHooks > 0) {
              spinner.succeed(
                attributionHooks > 1
                  ? `Commit attribution installed in ${attributionHooks} service repos`
                  : 'Commit attribution installed (.git/hooks/prepare-commit-msg)'
              )
            }
          } else {
            spinner.warn('No .git directory found — skipping pre-commit hook (not a git repo?)')
          }
        }

        // ----------------------------------------------------------------
        // 10. Generate .claude/commands/ slash commands
        // ----------------------------------------------------------------
        spinner.start('Generating Claude slash commands…')
        const primaryStack = isWorkspaceMode
          ? workspaceApps[0].language   // use first app's language for shared prompts
          : (answers.language ?? 'typescript')
        const written = await generateClaudeCommands(projectRoot, {
          projectName: answers.projectName,
          stack: primaryStack,
          patterns: answers.patterns,
          ...(isWorkspaceMode ? { apps: workspaceApps } : {}),
        })
        spinner.succeed(`Generated ${written.length} Claude slash commands in .claude/commands/`)

        // ----------------------------------------------------------------
        // 11. Chat-mode attribution hook (.claude/settings.json)
        //
        // Scaffolded alongside the slash commands rather than gated behind the
        // git-hook prompt: it is a repo file, not a git hook, so it is committed
        // and every teammate gets it from the clone. Without it, chat work can
        // only ever be reported by remembering `--level`, and a plain
        // `git commit` cannot report it at all.
        // ----------------------------------------------------------------
        spinner.start('Installing chat attribution hook…')
        const agentHook = await installAgentHook(projectRoot)
        if (agentHook === 'installed') {
          spinner.succeed('Chat attribution hook installed (.claude/settings.json)')
        } else if (agentHook === 'already-present') {
          spinner.succeed('Chat attribution hook already present')
        } else {
          spinner.warn(
            agentHook === 'unparseable'
              ? '.claude/settings.json could not be parsed — left untouched. Add the PostToolUse hook by hand.'
              : 'Could not write .claude/settings.json — chat edits will not be recorded.'
          )
        }

        // ----------------------------------------------------------------
        // Done
        // ----------------------------------------------------------------
        const modeLabel = isWorkspaceMode
          ? `workspace · ${workspaceApps.length} app${workspaceApps.length !== 1 ? 's' : ''}`
          : `${answers.language}${answers.framework !== 'none' ? '/' + answers.framework : ''}`

        process.stdout.write(
          '\n' +
          chalk.bold.green('  ✓  Project initialised: ') +
          chalk.bold(answers.projectName) +
          chalk.dim(` (${modeLabel})`) +
          '\n'
        )

        // Write initial live context into CLAUDE.md so it's ready from first session
        const initConfig = await loadConfig()
        void writeLiveContext(projectRoot, initConfig, coordinator)

        printApiKeySetup(answers.apiKeyEnv, answers.provider, projectRoot)
        printNextSteps(answers.apiKeyEnv)
      } catch (err: unknown) {
        spinner.fail('Initialisation failed')
        logger.error(err instanceof Error ? err.message : String(err))
        process.exit(1)
      }
    })
}
