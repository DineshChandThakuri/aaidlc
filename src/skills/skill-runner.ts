import type { AIClient } from '../core/ai-client.js'
import type { SkillDefinition, SkillExecutionContext, SkillResult } from '../types/skill.types.js'
import type { SkillRegistry } from './skill-registry.js'
import { logger } from '../core/logger.js'

export class SkillNotFoundError extends Error {
  readonly name = 'SkillNotFoundError'

  constructor(command: string, available: string[]) {
    super(
      `Unknown skill: "${command}". Available skills: ${available.join(', ')}`
    )
  }
}

export class SkillRunner {
  constructor(
    private readonly registry: SkillRegistry,
    private readonly aiClient: AIClient | null
  ) {}

  async run(
    command: string,
    args: string[],
    projectContext?: { name?: string; stack?: string; patterns?: string[] }
  ): Promise<SkillResult> {
    const skill = this.registry.resolve(command)
    if (!skill) {
      const available = this.registry.list().map(s => s.command)
      throw new SkillNotFoundError(command, available)
    }

    const ctx: SkillExecutionContext = {
      skillName:   skill.name,
      args,
      projectName: projectContext?.name,
      stack:       projectContext?.stack,
      patterns:    projectContext?.patterns,
    }

    const userInstruction = this.buildUserInstruction(skill, ctx)

    if (this.aiClient !== null) {
      // CLI mode: stream the AI response
      logger.skill(skill.name)
      let output = ''
      await this.aiClient.stream(skill.systemPrompt, userInstruction, chunk => {
        output += chunk
        logger.stream(chunk)
      })
      logger.stream('\n')
      return {
        skill:  skill.name,
        prompt: userInstruction,
        output,
        mode:   'cli',
      }
    }

    // Chat-prompt mode: no API key, print the formatted prompt for copy-paste
    this.printChatPrompt(skill, ctx)
    return {
      skill:  skill.name,
      prompt: userInstruction,
      mode:   'chat-prompt',
    }
  }

  printChatPrompt(skill: SkillDefinition, ctx: SkillExecutionContext): void {
    const divider = '─'.repeat(60)
    const userInstruction = this.buildUserInstruction(skill, ctx)
    const combinedPrompt = [skill.systemPrompt, '', userInstruction].join('\n')

    process.stdout.write('\n')
    process.stdout.write(divider + '\n')
    process.stdout.write(`SKILL: ${skill.command}\n`)
    process.stdout.write('Copy and paste the following into Claude, ChatGPT, or any AI chat:\n')
    process.stdout.write(divider + '\n')
    process.stdout.write(combinedPrompt + '\n')
    process.stdout.write(divider + '\n')
    process.stdout.write('\n')
  }

  private buildUserInstruction(skill: SkillDefinition, ctx: SkillExecutionContext): string {
    const parts: string[] = []

    if (ctx.args.length > 0) {
      parts.push(ctx.args.join(' '))
    }

    if (ctx.projectName !== undefined || ctx.stack !== undefined || (ctx.patterns !== undefined && ctx.patterns.length > 0)) {
      parts.push('')
      parts.push('Project context:')
      if (ctx.projectName !== undefined) parts.push(`- Name: ${ctx.projectName}`)
      if (ctx.stack !== undefined) parts.push(`- Stack: ${ctx.stack}`)
      if (ctx.patterns !== undefined && ctx.patterns.length > 0) {
        parts.push(`- Patterns: ${ctx.patterns.join(', ')}`)
      }
    }

    return parts.length > 0
      ? parts.join('\n')
      : `Run the ${skill.name} skill now.`
  }
}
