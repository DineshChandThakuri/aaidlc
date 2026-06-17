import Anthropic from '@anthropic-ai/sdk'
import { logger } from './logger.js'
import { OpenAIClient } from './providers/openai.client.js'
import { GeminiClient } from './providers/gemini.client.js'

export interface CompletionOptions {
  maxTokens?: number
  temperature?: number
}

export interface AIClient {
  complete(systemPrompt: string, userMessage: string, options?: CompletionOptions): Promise<string>
  stream(systemPrompt: string, userMessage: string, onChunk: (text: string) => void): Promise<void>
}

export class ClaudeClient implements AIClient {
  private client: Anthropic
  private model: string
  private maxAttempts = 3

  constructor(model: string, apiKeyEnv?: string) {
    const apiKey = process.env[apiKeyEnv ?? 'ANTHROPIC_API_KEY']
    if (!apiKey) {
      throw new Error(
        `Missing API key. Set the ${apiKeyEnv ?? 'ANTHROPIC_API_KEY'} environment variable.`
      )
    }
    this.client = new Anthropic({ apiKey })
    this.model = model
  }

  async complete(systemPrompt: string, userMessage: string, options?: CompletionOptions): Promise<string> {
    let lastError: unknown
    for (let attempt = 1; attempt <= this.maxAttempts; attempt++) {
      try {
        const response = await this.client.messages.create({
          model: this.model,
          max_tokens: options?.maxTokens ?? 8192,
          system: systemPrompt,
          messages: [{ role: 'user', content: userMessage }],
        })
        const block = response.content[0]
        if (block.type !== 'text') throw new Error('Unexpected response type from Claude')
        return block.text
      } catch (err: unknown) {
        lastError = err
        if (attempt < this.maxAttempts) {
          const delay = Math.pow(2, attempt) * 1000
          logger.warn(`Claude API error (attempt ${attempt}/${this.maxAttempts}), retrying in ${delay}ms...`)
          await new Promise(resolve => setTimeout(resolve, delay))
        }
      }
    }
    throw lastError
  }

  async stream(systemPrompt: string, userMessage: string, onChunk: (text: string) => void): Promise<void> {
    let lastError: unknown
    for (let attempt = 1; attempt <= this.maxAttempts; attempt++) {
      try {
        const stream = await this.client.messages.stream({
          model: this.model,
          max_tokens: 8192,
          system: systemPrompt,
          messages: [{ role: 'user', content: userMessage }],
        })
        for await (const event of stream) {
          if (
            event.type === 'content_block_delta' &&
            event.delta.type === 'text_delta'
          ) {
            onChunk(event.delta.text)
          }
        }
        return
      } catch (err: unknown) {
        lastError = err
        if (attempt < this.maxAttempts) {
          const delay = Math.pow(2, attempt) * 1000
          logger.warn(`Stream error (attempt ${attempt}/${this.maxAttempts}), retrying in ${delay}ms...`)
          await new Promise(resolve => setTimeout(resolve, delay))
        }
      }
    }
    throw lastError
  }
}

export function createAIClient(
  provider: string,
  model: string,
  apiKeyEnv?: string,
  baseUrl?: string
): AIClient {
  switch (provider) {
    case 'claude':
      return new ClaudeClient(model, apiKeyEnv)
    case 'openai':
      return new OpenAIClient(model, apiKeyEnv)
    case 'gemini':
      return new GeminiClient(model, apiKeyEnv)
    case 'openai-compatible':
      return new OpenAIClient(model, apiKeyEnv, baseUrl)
    default:
      throw new Error(
        `Unsupported AI provider: '${provider}'. Supported: claude | openai | gemini | openai-compatible`
      )
  }
}
