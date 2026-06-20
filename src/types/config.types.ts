export type LanguageType = 'typescript' | 'python' | 'java' | 'php' | 'go' | 'csharp' | 'ruby' | 'rust'

export type FrameworkType =
  | 'react' | 'nextjs' | 'vue' | 'nuxt' | 'angular' | 'svelte' | 'nestjs' | 'express' | 'fastify'
  | 'django' | 'fastapi' | 'flask'
  | 'spring-boot' | 'quarkus'
  | 'laravel' | 'symfony'
  | 'gin' | 'echo' | 'fiber'
  | 'aspnet-core'
  | 'rails'
  | 'axum' | 'actix'
  | 'none'

/** @deprecated Use LanguageType — kept for gate lookup tables that key on language */
export type StackType = LanguageType

export type AgentName = 'pm' | 'architect' | 'dev' | 'qa' | 'security' | 'reviewer' | 'devops' | 'docs'
export type AIProvider = 'claude' | 'openai' | 'gemini' | 'openai-compatible'
export type DesignPattern =
  | 'clean-architecture'
  | 'repository'
  | 'event-driven'
  | 'mvc'
  | 'microservices'
  | 'hexagonal'
  | 'cqrs'
export type SeverityLevel = 'critical' | 'high' | 'medium' | 'low'
export type GateName = 'design-review' | 'code-standards' | 'test-coverage' | 'security-scan'

export interface GateConfig {
  enabled: boolean
  blocking: boolean
}

export interface AaidConfig {
  project: {
    name: string
    language: LanguageType
    framework: FrameworkType
    patterns: DesignPattern[]
  }
  agents: {
    enabled: AgentName[]
    ai_provider: AIProvider
    model: string
    api_key_env?: string
    base_url?: string
    model_overrides?: Partial<Record<AgentName, string>>
  }
  standards: {
    enforce: 'strict' | 'warn' | 'off'
    rules: string[]
  }
  gates: {
    maxRetries: number
    design_review: GateConfig & { require_adr: boolean }
    code_standards: GateConfig & { max_lint_errors: number; max_complexity: number }
    test_coverage: GateConfig & {
      minimum_coverage: number
      require_unit_tests: boolean
      require_integration_tests: boolean
    }
    security_scan: GateConfig & { fail_on: SeverityLevel[] }
  }
  gate_phases?: Partial<Record<string, Array<{ gate: GateName; blocking: boolean }>>>
  discovery?: {
    competitor_analysis: boolean
    gtm_strategy: boolean
  }
}

/** Returns a human-readable label like "TypeScript (NestJS)" or "Python (Django)" */
export function stackLabel(config: AaidConfig): string {
  const { language, framework } = config.project
  return framework && framework !== 'none'
    ? `${language} (${framework})`
    : language
}
