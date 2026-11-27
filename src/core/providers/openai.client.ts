import OpenAI from 'openai'
import { logger } from '../logger.js'
import type { AIClient, CompletionOptions } from '../ai-client.js'

export class OpenAIClient implements AIClient {
  private client: OpenAI
  private model: string
  private maxAttempts = 3

  /**
   * Takes an already-resolved key — see `createAIClient`, which owns resolution
   * and rejects a missing key before constructing this. `apiKey` is only
   * undefined for a local openai-compatible endpoint reached via `baseUrl`.
   */
  constructor(model: string, apiKey: string | undefined, baseUrl?: string) {
    this.model = model

    this.client = new OpenAI({
      apiKey: apiKey ?? 'no-key-required',
      ...(baseUrl ? { baseURL: baseUrl } : {}),
    })
  }

  async complete(systemPrompt: string, userMessage: string, options?: CompletionOptions): Promise<string> {
    let lastError: unknown
    for (let attempt = 1; attempt <= this.maxAttempts; attempt++) {
      try {
        const response = await this.client.chat.completions.create({
          model: this.model,
          max_tokens: options?.maxTokens ?? 8192,
          temperature: options?.temperature ?? 0.7,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userMessage },
          ],
        })
        const content = response.choices[0]?.message?.content
        if (!content) throw new Error('Empty response from OpenAI')
        return content
      } catch (err: unknown) {
        lastError = err
        if (attempt < this.maxAttempts) {
          const delay = Math.pow(2, attempt) * 1000
          logger.warn(`OpenAI API error (attempt ${attempt}/${this.maxAttempts}), retrying in ${delay}ms…`)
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
        const stream = await this.client.chat.completions.create({
          model: this.model,
          max_tokens: 8192,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userMessage },
          ],
          stream: true,
        })
        for await (const chunk of stream) {
          const delta = chunk.choices[0]?.delta?.content
          if (delta) onChunk(delta)
        }
        return
      } catch (err: unknown) {
        lastError = err
        if (attempt < this.maxAttempts) {
          const delay = Math.pow(2, attempt) * 1000
          logger.warn(`Stream error (attempt ${attempt}/${this.maxAttempts}), retrying in ${delay}ms…`)
          await new Promise(resolve => setTimeout(resolve, delay))
        }
      }
    }
    throw lastError
  }
}
