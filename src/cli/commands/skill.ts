import { Command } from 'commander'
import chalk from 'chalk'
import ora from 'ora'
import { loadConfig } from '../../core/config-loader.js'
import { createAIClient, keySourceFrom } from '../../core/ai-client.js'
import { logger } from '../../core/logger.js'
import { competitorAnalysisSkill } from '../../skills/definitions/competitor-analysis.skill.js'
import { gtmStrategySkill } from '../../skills/definitions/gtm-strategy.skill.js'
import type { SkillDefinition, SkillResult } from '../../types/skill.types.js'

// ---------------------------------------------------------------------------
// Built-in skill registry
// ---------------------------------------------------------------------------

const ALL_SKILLS: SkillDefinition[] = [
  competitorAnalysisSkill,
  gtmStrategySkill,
  // Inline definitions for skills that don't yet have dedicated files
  {
    name: 'Generate Tests',
    command: '/generate-tests',
    aliases: ['/tests', '/gen-tests'],
    description: 'Generate comprehensive unit and integration tests for a source file.',
    chatUsage: '/generate-tests <path>  — e.g. /generate-tests src/payments.ts',
    systemPrompt: `You are an expert test engineer. Generate comprehensive tests for the source file provided. Include unit tests, edge cases, and integration tests where appropriate. Follow the project's existing test conventions.`,
  },
  {
    name: 'Review Code',
    command: '/review-code',
    aliases: ['/review', '/code-review'],
    description: 'Perform a thorough code review of a file or directory.',
    chatUsage: '/review-code <path>  — e.g. /review-code src/',
    systemPrompt: `You are a Senior Software Engineer performing a code review. Evaluate correctness, maintainability, security, performance, and adherence to SOLID principles. Provide specific, actionable feedback with line-level references where possible.`,
  },
  {
    name: 'Threat Model',
    command: '/threat-model',
    aliases: ['/threats', '/security-model'],
    description: 'Produce a STRIDE threat model for the current system architecture.',
    chatUsage: '/threat-model  — runs against the current architecture context',
    systemPrompt: `You are a Security Architect. Using the STRIDE methodology, produce a comprehensive threat model for the described system. For each threat: classify (Spoofing/Tampering/Repudiation/Information Disclosure/Denial of Service/Elevation of Privilege), rate likelihood and impact, and provide mitigations.`,
  },
  {
    name: 'Write Story',
    command: '/write-story',
    aliases: ['/story', '/new-story'],
    description: 'Write a well-structured user story with acceptance criteria.',
    chatUsage: '/write-story <brief>  — e.g. /write-story "user login"',
    systemPrompt: `You are a Product Manager and Business Analyst. Write a properly structured user story using the "As a / I want / So that" format. Include 3–6 measurable acceptance criteria written in Given/When/Then or plain English. Assign story points using Fibonacci scale.`,
  },
  {
    name: 'Design Architecture',
    command: '/design-architecture',
    aliases: ['/arch', '/design'],
    description: 'Design a component architecture for a described service or feature.',
    chatUsage: '/design-architecture <description>  — e.g. /design-architecture "payment service"',
    systemPrompt: `You are a Principal Software Architect. Design a production-grade component architecture for the described service. Include: component responsibilities, interfaces, data flow, technology choices with justification, and a Mermaid diagram. Apply clean architecture and SOLID principles.`,
  },
  {
    name: 'Generate Docs',
    command: '/generate-docs',
    aliases: ['/docs', '/document'],
    description: 'Generate API and usage documentation for a named component or service.',
    chatUsage: '/generate-docs <component>  — e.g. /generate-docs "UserService"',
    systemPrompt: `You are a Technical Writer and Developer Advocate. Generate comprehensive documentation for the described component. Include: overview, API reference (methods, parameters, return types, examples), error handling, integration examples, and a quick-start guide. Use clear Markdown formatting.`,
  },
]

// ---------------------------------------------------------------------------
// Skill lookup
// ---------------------------------------------------------------------------

function findSkill(commandOrAlias: string): SkillDefinition | undefined {
  const needle = commandOrAlias.startsWith('/') ? commandOrAlias : `/${commandOrAlias}`
  return ALL_SKILLS.find(
    s => s.command === needle || s.aliases.includes(needle)
  )
}

// ---------------------------------------------------------------------------
// Print skill table
// ---------------------------------------------------------------------------

function printSkillList(): void {
  const colWidth = {
    command: 26,
    aliases: 28,
    description: 0,
  }

  const header =
    chalk.bold.cyan('  Command'.padEnd(colWidth.command)) +
    chalk.bold.cyan('Aliases'.padEnd(colWidth.aliases)) +
    chalk.bold.cyan('Description')

  process.stdout.write('\n')
  process.stdout.write(chalk.bold('  AAID SKILLS\n'))
  process.stdout.write(chalk.dim('  ' + '─'.repeat(80)) + '\n')
  process.stdout.write(header + '\n')
  process.stdout.write(chalk.dim('  ' + '─'.repeat(80)) + '\n')

  for (const skill of ALL_SKILLS) {
    const aliases = skill.aliases.join(', ')
    const row =
      chalk.green(('  ' + skill.command).padEnd(colWidth.command)) +
      chalk.dim(aliases.padEnd(colWidth.aliases)) +
      skill.description
    process.stdout.write(row + '\n')
  }

  process.stdout.write(chalk.dim('  ' + '─'.repeat(80)) + '\n\n')
  process.stdout.write(
    chalk.dim(`  ${ALL_SKILLS.length} skill(s) available.\n`) +
    chalk.dim('  Usage: aaid skill <command> [args...]\n\n')
  )
}

// ---------------------------------------------------------------------------
// Run a skill
// ---------------------------------------------------------------------------

async function runSkill(
  skillDef: SkillDefinition,
  args: string[],
  opts: { stage?: string }
): Promise<SkillResult> {
  // Build user message from args
  let userMessage = args.join(' ')
  if (opts.stage) userMessage += ` --stage ${opts.stage}`

  // Try to load config + AI client
  try {
    const config = await loadConfig()
    const aiClient = createAIClient(
      config.agents.ai_provider,
      config.agents.model,
      keySourceFrom(config.agents),
      config.agents.base_url
    )

    logger.skill(skillDef.name)

    const spinner = ora(`Running skill: ${skillDef.name}…`).start()
    let output = ''

    await aiClient.stream(skillDef.systemPrompt, userMessage, (chunk) => {
      output += chunk
      spinner.stop()
      process.stdout.write(chunk)
    })

    process.stdout.write('\n')
    spinner.stop()

    return {
      skill: skillDef.name,
      prompt: userMessage,
      output,
      mode: 'cli',
    }
  } catch (err: unknown) {
    // Config not found or API key missing — fall back to chat-prompt mode
    const isConfigMissing =
      err instanceof Error &&
      (err.message.includes('aaid.config.yaml') || err.message.includes('API key'))

    if (isConfigMissing) {
      logger.warn('Config or API key not available — running in chat-prompt mode')
      const chatPrompt = buildChatPrompt(skillDef, userMessage)
      process.stdout.write('\n' + chalk.bold.magenta('Chat prompt:') + '\n\n')
      process.stdout.write(chalk.dim('─'.repeat(60)) + '\n')
      process.stdout.write(chatPrompt + '\n')
      process.stdout.write(chalk.dim('─'.repeat(60)) + '\n\n')

      return {
        skill: skillDef.name,
        prompt: chatPrompt,
        mode: 'chat-prompt',
      }
    }

    throw err
  }
}

function buildChatPrompt(skill: SkillDefinition, userMessage: string): string {
  return `${skill.systemPrompt}\n\n---\n\n${userMessage || `[No arguments provided — describe your ${skill.name.toLowerCase()} context here]`}`
}

// ---------------------------------------------------------------------------
// Register
// ---------------------------------------------------------------------------

export function registerSkillCommand(program: Command): void {
  program
    .command('skill [command] [args...]')
    .description(
      'Run a skill command or list all skills.\n' +
      '  Examples:\n' +
      '    aaid skill list\n' +
      '    aaid skill competitor-analysis "my saas"\n' +
      '    aaid skill gtm "my saas" --stage early\n' +
      '    aaid skill generate-tests src/payments.ts\n' +
      '    aaid skill review-code src/\n' +
      '    aaid skill threat-model\n' +
      '    aaid skill write-story "user login"\n' +
      '    aaid skill design-architecture "payment service"\n' +
      '    aaid skill generate-docs "UserService"'
    )
    .option('--stage <stage>', 'Stage flag for GTM skill (early | growth | scale)')
    .action(async (command: string | undefined, args: string[], opts: { stage?: string }) => {
      // ----------------------------------------------------------------
      // aaid skill list
      // ----------------------------------------------------------------
      if (!command || command === 'list') {
        printSkillList()
        return
      }

      // ----------------------------------------------------------------
      // Look up the skill
      // ----------------------------------------------------------------
      const skillDef = findSkill(command)

      if (!skillDef) {
        logger.error(
          `Unknown skill: "${command}". Run \`aaid skill list\` to see all available skills.`
        )
        process.exit(1)
      }

      try {
        await runSkill(skillDef, args, opts)
      } catch (err: unknown) {
        logger.error(err instanceof Error ? err.message : String(err))
        process.exit(1)
      }
    })
}
