import { GoogleGenerativeAI } from '@google/generative-ai'
import { logger } from '../logger.js'
import type { AIClient, CompletionOptions } from '../ai-client.js'

export class GeminiClient implements AIClient {
  private genAI: GoogleGenerativeAI
  private model: string
  private maxAttempts = 3

  /** Takes an already-resolved key — see `createAIClient`. */
  constructor(model: string, apiKey: string) {
    this.model = model
    this.genAI = new GoogleGenerativeAI(apiKey)
  }

  async complete(systemPrompt: string, userMessage: string, options?: CompletionOptions): Promise<string> {
    let lastError: unknown
    for (let attempt = 1; attempt <= this.maxAttempts; attempt++) {
      try {
        const model = this.genAI.getGenerativeModel({
          model: this.model,
          systemInstruction: systemPrompt,
          generationConfig: {
            maxOutputTokens: options?.maxTokens ?? 8192,
            temperature: options?.temperature ?? 0.7,
          },
        })
        const result = await model.generateContent(userMessage)
        return result.response.text()
      } catch (err: unknown) {
        lastError = err
        if (attempt < this.maxAttempts) {
          const delay = Math.pow(2, attempt) * 1000
          logger.warn(`Gemini API error (attempt ${attempt}/${this.maxAttempts}), retrying in ${delay}ms…`)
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
        const model = this.genAI.getGenerativeModel({
          model: this.model,
          systemInstruction: systemPrompt,
          generationConfig: { maxOutputTokens: 8192 },
        })
        const result = await model.generateContentStream(userMessage)
        for await (const chunk of result.stream) {
          const text = chunk.text()
          if (text) onChunk(text)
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
