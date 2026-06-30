import { Command } from 'commander'
import ora from 'ora'
import path from 'path'
import fs from 'fs-extra'
import { loadConfig } from '../../core/config-loader.js'
import { createAIClient } from '../../core/ai-client.js'
import { logger } from '../../core/logger.js'
import type { AaidConfig, LanguageType } from '../../types/config.types.js'
import { stackLabel } from '../../types/config.types.js'

// ---------------------------------------------------------------------------
// Codebase scanner — builds context text from existing project files
// ---------------------------------------------------------------------------

const MANIFEST_FILES: Partial<Record<LanguageType, string[]>> = {
  typescript: ['package.json'],
  python:     ['pyproject.toml', 'setup.py', 'requirements.txt'],
  php:        ['composer.json'],
  java:       ['pom.xml', 'build.gradle'],
  go:         ['go.mod'],
  ruby:       ['Gemfile'],
  rust:       ['Cargo.toml'],
  csharp:     ['*.csproj', '*.sln'],
}

const ENTRY_POINTS: Partial<Record<LanguageType, string[]>> = {
  typescript: ['src/index.ts', 'src/app.ts', 'src/server.ts', 'src/main.ts'],
  python:     ['app.py', 'main.py', 'src/main.py', 'manage.py', 'wsgi.py'],
  php:        ['routes/web.php', 'routes/api.php', 'app/Http/Kernel.php'],
  java:       ['src/main/java/Application.java', 'src/main/resources/application.properties'],
  go:         ['main.go', 'cmd/main.go'],
  ruby:       ['config/routes.rb', 'app/controllers/application_controller.rb'],
  rust:       ['src/main.rs', 'src/lib.rs'],
  csharp:     ['Program.cs', 'Startup.cs'],
}

async function readFileSafe(filePath: string, maxChars = 3000): Promise<string | null> {
  if (!(await fs.pathExists(filePath))) return null
  const content = await fs.readFile(filePath, 'utf8')
  return content.slice(0, maxChars)
}

async function buildDirTree(dir: string, depth: number, root: string): Promise<string> {
  if (depth === 0) return ''
  const entries = await fs.readdir(dir, { withFileTypes: true })
  const lines: string[] = []
  for (const entry of entries) {
    if (['node_modules', '.git', 'dist', 'build', '__pycache__', 'vendor', 'target'].includes(entry.name)) continue
    const rel = path.relative(root, path.join(dir, entry.name))
    if (entry.isDirectory()) {
      lines.push(`${rel}/`)
      const sub = await buildDirTree(path.join(dir, entry.name), depth - 1, root)
      if (sub) lines.push(...sub.split('\n').map(l => '  ' + l))
    } else {
      lines.push(rel)
    }
  }
  return lines.join('\n')
}

async function buildCodebaseSummary(root: string, config: AaidConfig): Promise<string> {
  const sections: string[] = []

  // 1. Package manifests
  const manifests = MANIFEST_FILES[config.project.language] ?? ['package.json']
  for (const mf of manifests) {
    const content = await readFileSafe(path.join(root, mf))
    if (content) {
      sections.push(`## ${mf}\n\`\`\`\n${content}\n\`\`\``)
      break // use first found
    }
  }

  // 2. Existing README
  const readme = await readFileSafe(path.join(root, 'README.md'), 4000)
  if (readme) sections.push(`## README.md\n${readme}`)

  // 3. Directory structure
  const srcDir = path.join(root, 'src')
  const appDir = path.join(root, 'app')
  const scanDir = (await fs.pathExists(srcDir)) ? srcDir : (await fs.pathExists(appDir)) ? appDir : null
  if (scanDir) {
    const tree = await buildDirTree(scanDir, 3, root)
    sections.push(`## Source Directory Structure\n\`\`\`\n${tree}\n\`\`\``)
  } else {
    const rootTree = await buildDirTree(root, 2, root)
    sections.push(`## Project Structure\n\`\`\`\n${rootTree}\n\`\`\``)
  }

  // 4. Entry point files (up to 3)
  const entryPoints = ENTRY_POINTS[config.project.language] ?? []
  let epCount = 0
  for (const ep of entryPoints) {
    if (epCount >= 3) break
    const content = await readFileSafe(path.join(root, ep), 2000)
    if (content) {
      sections.push(`## Entry Point: ${ep}\n\`\`\`\n${content}\n\`\`\``)
      epCount++
    }
  }

  return sections.join('\n\n---\n\n')
}

// ---------------------------------------------------------------------------
// AI prompts for each artifact
// ---------------------------------------------------------------------------

function requirementsPrompt(config: AaidConfig, codebaseSummary: string): string {
  return `You are a Principal Product Manager analyzing an existing ${stackLabel(config)} codebase to generate a requirements document for brownfield onboarding into aaidlc.

## Existing Codebase Context

${codebaseSummary}

## Your Task

Generate a comprehensive requirements.md document that:
1. **Infers existing requirements** from the features, API routes, components, and modules visible in the code. Mark each as "Status: Implemented".
2. **Identifies gaps** — capabilities that appear missing or partially implemented. Mark these as "Status: Planned".
3. **Organises into epics** — group related functionality into 5–10 logical epics.
4. **Writes user stories** per epic with acceptance criteria (Given/When/Then format where possible).
5. Lists **Non-Functional Requirements** inferred from the tech stack and project structure.

Format exactly as you would a requirements.md artifact — complete document, no placeholders.`
}

function architecturePrompt(config: AaidConfig, codebaseSummary: string): string {
  return `You are a Principal Software Architect documenting the ACTUAL architecture of an existing ${stackLabel(config)} project for brownfield onboarding into aaidlc.

## Existing Codebase Context

${codebaseSummary}

## Your Task

Generate a comprehensive architecture.md document that describes the REAL architecture (not a hypothetical), including:

1. **Architecture Diagram (Mermaid)** — draw the actual components and relationships visible in the code.
2. **Architecture Decision Records (ADRs)** — write one ADR per major decision you can infer from the code (technology choice, structure pattern, integration approach). Minimum 3 ADRs.
3. **Design Pattern Application** — identify which patterns are in use (MVC, repository, service layer, event-driven, etc.) with evidence from the code.
4. **Component Breakdown** — every major module, service, or layer with its single responsibility and key dependencies.
5. **Data Model Overview** — infer entities and relationships from model files, schemas, or database interaction code.
6. **API Contract Sketch** — list the main API endpoints or event contracts visible in the routes/controllers.

If the code is incomplete or you cannot infer something, state "Not determinable from current codebase" rather than guessing.`
}

function backlogPrompt(config: AaidConfig, codebaseSummary: string): string {
  return `You are a Principal Scrum Master creating a migration backlog for an existing ${stackLabel(config)} project being onboarded into aaidlc.

## Existing Codebase Context

${codebaseSummary}

## Your Task

Generate a comprehensive backlog.md document for brownfield onboarding:

1. **Completed Stories** — create backlog stories for features that are ALREADY IMPLEMENTED in the code. Mark each as status: done. Group by epic.
2. **Tech Debt Stories** — identify technical debt visible in the code (missing tests, TODO comments, code smells, outdated dependencies). Mark as status: todo, priority: P2/P3.
3. **Missing Capabilities** — identify gaps or partially implemented features. Mark as status: todo, priority: P1 if critical.
4. **Migration Stories** — stories specifically for adopting aaidlc practices: adding missing tests, documenting architecture, setting up CI/CD, etc.

Use STORY-XXX IDs starting from STORY-001. Include story points and acceptance criteria for all pending (non-done) stories. Group everything under epics.`
}

// ---------------------------------------------------------------------------
// Register
// ---------------------------------------------------------------------------

export function registerMigrateCommand(program: Command): void {
  program
    .command('migrate')
    .description('Brownfield onboarding — analyse an existing codebase and generate aaidlc artifacts')
    .option(
      '-a, --artifacts <list>',
      'Comma-separated list of artifacts to generate: requirements,architecture,backlog (default: all)',
      'requirements,architecture,backlog'
    )
    .action(async (opts: { artifacts: string }) => {
      const requestedKeys = opts.artifacts.split(',').map(s => s.trim()).filter(Boolean)
      const validKeys = ['requirements', 'architecture', 'backlog']
      const invalid = requestedKeys.filter(k => !validKeys.includes(k))
      if (invalid.length > 0) {
        logger.error(`Unknown artifact(s): ${invalid.join(', ')}. Valid: ${validKeys.join(', ')}`)
        process.exit(1)
      }

      const spinner = ora('Loading config…').start()

      try {
        const config = await loadConfig()
        spinner.succeed(`Config loaded — project: ${config.project.name} (${stackLabel(config)})`)

        const projectRoot = process.cwd()

        // ── Check if artifacts already exist ─────────────────────────────
        const planningDir = path.join(projectRoot, 'aaid_artifacts', 'planning')
        const existingWarnings: string[] = []
        for (const key of requestedKeys) {
          const p = path.join(planningDir, key, `${key}.md`)
          if (await fs.pathExists(p)) existingWarnings.push(`${key}.md`)
        }
        if (existingWarnings.length > 0) {
          spinner.warn(`These artifacts already exist and will be overwritten: ${existingWarnings.join(', ')}`)
        }

        // ── Scan codebase ─────────────────────────────────────────────────
        spinner.start('Scanning codebase…')
        const codebaseSummary = await buildCodebaseSummary(projectRoot, config)
        spinner.succeed('Codebase scanned')

        // ── Set up AI client ──────────────────────────────────────────────
        const aiClient = createAIClient(
          config.agents.ai_provider,
          config.agents.model,
          config.agents.api_key_env,
          config.agents.base_url
        )

        // ── Generate each requested artifact ──────────────────────────────
        const prompts: Record<string, (c: AaidConfig, s: string) => string> = {
          requirements: requirementsPrompt,
          architecture: architecturePrompt,
          backlog:      backlogPrompt,
        }

        const outputPaths: Record<string, string> = {
          requirements: 'aaid_artifacts/planning/requirements/requirements.md',
          architecture: 'aaid_artifacts/planning/architecture/architecture.md',
          backlog:      'aaid_artifacts/planning/backlog/backlog.md',
        }

        for (const key of requestedKeys) {
          spinner.start(`Generating ${key}… (this may take a minute)`)
          const prompt = prompts[key](config, codebaseSummary)
          const content = await aiClient.complete(
            'You are an expert software architect and product manager specializing in brownfield codebase analysis and migration.',
            prompt
          )
          const outPath = path.join(projectRoot, outputPaths[key])
          await fs.outputFile(outPath, content, 'utf8')
          spinner.succeed(`Generated ${outputPaths[key]}`)
        }

        logger.success('\nMigration complete.')
        process.stdout.write('\nGenerated artifacts:\n')
        for (const key of requestedKeys) {
          process.stdout.write(`  • ${outputPaths[key]}\n`)
        }
        process.stdout.write('\nNext steps:\n')
        process.stdout.write('  1. Review and edit the generated artifacts — AI inference is a starting point\n')
        process.stdout.write('  2. Run `aaid status` to see your project health\n')
        process.stdout.write('  3. Run `aaid gate run all` to check code quality\n')
        process.stdout.write('  4. Start a sprint with `aaid sprint create`\n\n')
      } catch (err: unknown) {
        spinner.fail('Migration failed')
        logger.error(err instanceof Error ? err.message : String(err))
        process.exit(1)
      }
    })
}
