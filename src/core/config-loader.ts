import { cosmiconfig } from 'cosmiconfig'
import { z } from 'zod'
import type { AaidConfig, LanguageType, FrameworkType, SeverityLevel, AIProvider } from '../types/config.types.js'

const gateConfigSchema = z.object({
  enabled: z.boolean().default(true),
  blocking: z.boolean().default(true),
})

const configSchema = z.object({
  project: z.object({
    name: z.string().min(1),
    language: z.enum(['typescript', 'python', 'java', 'php', 'go', 'csharp', 'ruby', 'rust'] as [LanguageType, ...LanguageType[]]),
    framework: z.enum(['react','nextjs','vue','nuxt','angular','svelte','nestjs','express','fastify','django','fastapi','flask','spring-boot','quarkus','laravel','symfony','gin','echo','fiber','aspnet-core','rails','axum','actix','none'] as [FrameworkType, ...FrameworkType[]]).default('none'),
    patterns: z.array(z.string()).default([]),
  }),
  agents: z.object({
    enabled: z.array(z.string()).default(['pm', 'architect', 'dev', 'qa', 'security', 'reviewer', 'docs', 'devops']),
    ai_provider: z.enum(['claude', 'openai', 'gemini', 'openai-compatible'] as [AIProvider, ...AIProvider[]]).default('claude'),
    model: z.string().default('claude-sonnet-4-6'),
    api_key_env: z.string().optional(),
    base_url: z.string().optional(),
    model_overrides: z.record(z.string()).optional(),
  }),
  standards: z.object({
    enforce: z.enum(['strict', 'warn', 'off']).default('strict'),
    rules: z.array(z.string()).default([]),
  }).default({}),
  gates: z.object({
    maxRetries: z.number().int().min(0).max(10).default(3),
    design_review: gateConfigSchema.extend({ require_adr: z.boolean().default(true) }).default({}),
    code_standards: gateConfigSchema.extend({
      max_lint_errors: z.number().default(0),
      max_complexity: z.number().default(10),
    }).default({}),
    test_coverage: gateConfigSchema.extend({
      minimum_coverage: z.number().min(0).max(100).default(80),
      require_unit_tests: z.boolean().default(true),
      require_integration_tests: z.boolean().default(true),
    }).default({}),
    security_scan: gateConfigSchema.extend({
      fail_on: z.array(z.enum(['critical', 'high', 'medium', 'low'] as [SeverityLevel, ...SeverityLevel[]])).default(['critical', 'high']),
    }).default({}),
  }).default({}),
  gate_phases: z.record(z.array(z.object({
    gate: z.string(),
    blocking: z.boolean(),
  }))).optional(),
  discovery: z.object({
    competitor_analysis: z.boolean().default(false),
    gtm_strategy: z.boolean().default(false),
  }).optional(),
})

let cachedConfig: AaidConfig | null = null

export async function loadConfig(searchFrom?: string): Promise<AaidConfig> {
  if (cachedConfig) return cachedConfig

  const explorer = cosmiconfig('aaid', {
    searchPlaces: [
      'aaid.config.yaml',
      'aaid.config.yml',
      'aaid.config.json',
      '.aaid/aaid.config.yaml',
    ],
  })

  const result = await explorer.search(searchFrom ?? process.cwd())

  if (!result || result.isEmpty) {
    throw new Error(
      'No aaid.config.yaml found. Run `aaid init` to scaffold your configuration.'
    )
  }

  const parsed = configSchema.safeParse(result.config)
  if (!parsed.success) {
    const issues = parsed.error.issues.map(i => `  ${i.path.join('.')}: ${i.message}`).join('\n')
    throw new Error(`Invalid aaid.config.yaml:\n${issues}`)
  }

  cachedConfig = parsed.data as AaidConfig
  return cachedConfig
}

export function clearConfigCache(): void {
  cachedConfig = null
}
