import { dirname } from 'node:path'
import { cosmiconfig } from 'cosmiconfig'
import { z } from 'zod'
import { looksLikeSecret, isValidEnvVarName, maskSecret } from './secret-utils.js'
import type { AaidConfig, LanguageType, FrameworkType, SeverityLevel, AIProvider } from '../types/config.types.js'

const LANGUAGES = ['typescript', 'python', 'java', 'php', 'go', 'csharp', 'ruby', 'rust'] as [LanguageType, ...LanguageType[]]
const FRAMEWORKS = ['react','nextjs','vue','nuxt','angular','svelte','nestjs','express','fastify','django','fastapi','flask','spring-boot','quarkus','laravel','symfony','gin','echo','fiber','aspnet-core','blazor-server','blazor-wasm','minimal-api','grpc','maui','wpf','rails','axum','actix','none'] as [FrameworkType, ...FrameworkType[]]

const gateConfigSchema = z.object({
  enabled: z.boolean().default(true),
  blocking: z.boolean().default(true),
})

const workspaceAppSchema = z.object({
  name: z.string().min(1),
  path: z.string().min(1),
  language: z.enum(LANGUAGES),
  framework: z.enum(FRAMEWORKS).default('none'),
  patterns: z.array(z.string()).optional(),
})

const configSchema = z.object({
  workspace: z.boolean().optional(),
  apps: z.array(workspaceAppSchema).optional(),

  project: z.object({
    name: z.string().min(1),
    // In workspace mode this field is optional (per-app language takes over). Default 'typescript'
    // keeps backwards compatibility for workspace configs that omit the project-level language.
    language: z.enum(LANGUAGES).default('typescript'),
    framework: z.enum(FRAMEWORKS).default('none'),
    patterns: z.array(z.string()).default([]),
  }),
  agents: z.object({
    enabled: z.array(z.string()).default(['pm', 'designer', 'architect', 'dev', 'qa', 'security', 'reviewer', 'docs', 'devops']),
    ai_provider: z.enum(['claude', 'openai', 'gemini', 'openai-compatible'] as [AIProvider, ...AIProvider[]]).default('claude'),
    model: z.string().default('claude-sonnet-4-6'),
    api_key_env: z.string().optional(),
    /**
     * Shell command whose stdout is the API key (e.g. `op read op://…`).
     * Consulted only when the environment variable is unset — lets a project
     * use a secret manager with nothing sensitive on disk.
     */
    api_key_command: z.string().optional(),
    base_url: z.string().optional(),
    model_overrides: z.record(z.string()).optional(),
  }),
  standards: z.object({
    enforce: z.enum(['strict', 'warn', 'off']).default('strict'),
    rules: z.array(z.string()).default([]),
  }).default({}),
  attribution: z.object({
    enabled: z.boolean().default(true),
    coauthor: z.boolean().default(true),
    coauthor_domain: z.string().optional(),
  }).default({}),
  reports: z.object({
    contributor_identity: z.enum(['aggregate', 'pseudonymous', 'named']).default('aggregate'),
  }).default({}),
  gates: z.object({
    maxRetries: z.number().int().min(0).max(10).default(3),
    design_review: gateConfigSchema.extend({ require_adr: z.boolean().default(true) }).default({}),
    ux_review: gateConfigSchema.extend({ require_accessibility: z.boolean().default(true) }).default({}),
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
    adversarial_review: z.object({
      enabled:  z.boolean().default(true),
      blocking: z.boolean().default(false),   // advisory by default — opt in to blocking
      block_on: z.array(z.enum(['critical', 'high', 'medium', 'low'] as [SeverityLevel, ...SeverityLevel[]])).default(['critical']),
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
}).superRefine((data, ctx) => {
  if (data.workspace && (!data.apps || data.apps.length === 0)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['apps'],
      message: 'workspace: true requires at least one entry in apps[]',
    })
  }

  // `api_key_env` takes the NAME of an environment variable. Earlier versions of
  // the init wizard phrased the prompt ambiguously enough that people pasted the
  // key itself, which silently committed a live credential to a tracked file and
  // then failed at runtime with a confusing "set the sk-… variable" error.
  // Fail loud on every command until it is corrected — the credential is already
  // compromised at this point, so letting the run continue does no favours.
  const keyEnv = data.agents.api_key_env
  if (keyEnv && keyEnv.trim()) {
    const value = keyEnv.trim()
    if (looksLikeSecret(value)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['agents', 'api_key_env'],
        message:
          `holds what looks like an API key (${maskSecret(value)}), not a variable name.\n\n` +
          `  Fix it in aaid.config.yaml:\n` +
          `    api_key_env: "OPENAI_API_KEY"      # the NAME, for your provider\n\n` +
          `  Then supply the key itself one of these ways:\n` +
          `    - set that environment variable, or\n` +
          `    - put OPENAI_API_KEY=<key> in .env beside aaid.config.yaml, or\n` +
          `    - set agents.api_key_command to a secret-manager command.\n\n` +
          `  Revoke and reissue this key — it has been sitting in plaintext in a\n` +
          `  config file, and may be in your git history or a synced folder.`,
      })
    } else if (!isValidEnvVarName(value)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['agents', 'api_key_env'],
        message:
          `"${value}" is not a valid environment-variable name. ` +
          `Use letters, digits and underscores only — e.g. "OPENAI_API_KEY".`,
      })
    }
  }
})

let cachedConfig: AaidConfig | null = null
let cachedConfigDir: string | null = null

/**
 * Directory the active `aaid.config.yaml` was found in — the project root, which
 * in a polyrepo workspace is *above* the service you may be standing in. Callers
 * that resolve project-relative files (`.env`) must use this, not `process.cwd()`.
 *
 * Null until `loadConfig` has run.
 */
export function getConfigDir(): string | null {
  return cachedConfigDir
}

export async function loadConfig(searchFrom?: string): Promise<AaidConfig> {
  if (cachedConfig) return cachedConfig

  const explorer = cosmiconfig('aaid', {
    searchPlaces: [
      'aaid.config.yaml',
      'aaid.config.yml',
      'aaid.config.json',
      '.aaid/aaid.config.yaml',
    ],
    // cosmiconfig v9's default strategy only inspects the starting directory and
    // stops at the first .git/package.json boundary — which breaks polyrepo
    // workspaces where the config lives at the workspace root ABOVE each service's
    // own git repo. 'global' restores upward directory-tree search so a gate run
    // (or any command) invoked from inside a service still finds the root config.
    searchStrategy: 'global',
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
  cachedConfigDir = dirname(result.filepath)
  return cachedConfig
}

export function clearConfigCache(): void {
  cachedConfig = null
  cachedConfigDir = null
}
