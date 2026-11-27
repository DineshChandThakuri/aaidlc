import Anthropic from '@anthropic-ai/sdk'
import { logger } from './logger.js'
import { OpenAIClient } from './providers/openai.client.js'
import { GeminiClient } from './providers/gemini.client.js'
import { resolveApiKey, defaultApiKeyEnv, apiKeyHelp, type ApiKeySource } from './api-key.js'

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

  /** Takes an already-resolved key — see `createAIClient`. */
  constructor(model: string, apiKey: string) {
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

/** Builds the key source for the configured provider from an `agents` config block. */
export function keySourceFrom(agents: {
  api_key_env?: string
  api_key_command?: string
}): ApiKeySource {
  return { envName: agents.api_key_env, command: agents.api_key_command }
}

export function createAIClient(
  provider: string,
  model: string,
  keySource: ApiKeySource = {},
  baseUrl?: string
): AIClient {
  if (!['claude', 'openai', 'gemini', 'openai-compatible'].includes(provider)) {
    throw new Error(
      `Unsupported AI provider: '${provider}'. Supported: claude | openai | gemini | openai-compatible`
    )
  }

  // Single point where a credential enters the process. Keep it that way: the
  // clients below receive the value and never look at the environment themselves.
  const apiKey = resolveApiKey(provider, keySource)

  // A local openai-compatible endpoint (Ollama, LM Studio) needs no credential.
  const keyOptional = provider === 'openai-compatible' && Boolean(baseUrl)

  if (!apiKey && !keyOptional) {
    throw new Error(apiKeyHelp(provider, keySource.envName ?? defaultApiKeyEnv(provider)))
  }

  switch (provider) {
    case 'claude':
      return new ClaudeClient(model, apiKey as string)
    case 'openai':
      return new OpenAIClient(model, apiKey as string)
    case 'gemini':
      return new GeminiClient(model, apiKey as string)
    default:
      return new OpenAIClient(model, apiKey, baseUrl)
  }
}
