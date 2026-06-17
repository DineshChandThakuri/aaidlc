import type { AIClient } from '../core/ai-client.js'
import type { ContextManager } from '../core/context-manager.js'
import type { AaidConfig, AgentName } from '../types/config.types.js'
import type { ContextEnvelope, AgentOutput } from '../types/agent.types.js'
import { logger } from '../core/logger.js'

export abstract class BaseAgent {
  abstract readonly name: AgentName
  abstract readonly role: string

  constructor(
    protected config: AaidConfig,
    protected aiClient: AIClient,
    protected contextManager: ContextManager
  ) {}

  abstract buildSystemPrompt(context: ContextEnvelope): string

  protected parseOutput(raw: string): AgentOutput {
    const sections: Record<string, string> = {}
    const sectionRegex = /^#{2,3}\s+(.+)$/gm
    let match: RegExpExecArray | null
    const indices: Array<{ title: string; start: number }> = []

    while ((match = sectionRegex.exec(raw)) !== null) {
      indices.push({ title: match[1].trim(), start: match.index })
    }

    for (let i = 0; i < indices.length; i++) {
      const start   = indices[i].start + indices[i].title.length + 4
      const end     = indices[i + 1]?.start ?? raw.length
      sections[indices[i].title.toLowerCase().replace(/\s+/g, '-')] = raw.slice(start, end).trim()
    }

    return { agent: this.name, content: raw, sections }
  }

  async run(envelope: ContextEnvelope, instruction: string): Promise<AgentOutput> {
    logger.agent(this.name, instruction.slice(0, 60))
    const systemPrompt = this.buildSystemPrompt(envelope)
    let raw = ''

    await this.aiClient.stream(systemPrompt, instruction, chunk => {
      raw += chunk
      logger.stream(chunk)
    })

    logger.stream('\n')
    return this.parseOutput(raw)
  }
}
