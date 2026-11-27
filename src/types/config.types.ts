export type LanguageType = 'typescript' | 'python' | 'java' | 'php' | 'go' | 'csharp' | 'ruby' | 'rust'

export type FrameworkType =
  | 'react' | 'nextjs' | 'vue' | 'nuxt' | 'angular' | 'svelte' | 'nestjs' | 'express' | 'fastify'
  | 'django' | 'fastapi' | 'flask'
  | 'spring-boot' | 'quarkus'
  | 'laravel' | 'symfony'
  | 'gin' | 'echo' | 'fiber'
  | 'aspnet-core' | 'blazor-server' | 'blazor-wasm' | 'minimal-api' | 'grpc' | 'maui' | 'wpf'
  | 'rails'
  | 'axum' | 'actix'
  | 'none'

/** @deprecated Use LanguageType — kept for gate lookup tables that key on language */
export type StackType = LanguageType

export type AgentName = 'pm' | 'designer' | 'architect' | 'dev' | 'qa' | 'security' | 'reviewer' | 'devops' | 'docs'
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
export type GateName = 'design-review' | 'ux-review' | 'code-standards' | 'test-coverage' | 'security-scan'

export interface GateConfig {
  enabled: boolean
  blocking: boolean
}

// ---------------------------------------------------------------------------
// Workspace types
// ---------------------------------------------------------------------------

/** One app/service within a workspace. Each has its own language and path. */
export interface WorkspaceApp {
  name: string           // "frontend" | "auth-service" | "apps/web"
  path: string           // "./frontend" | "./apps/web"
  language: LanguageType
  framework: FrameworkType
  patterns?: string[]    // overrides workspace-level patterns when set
}

// ---------------------------------------------------------------------------
// Main config
// ---------------------------------------------------------------------------

export interface AaidConfig {
  /** Set to true when this is a multi-service workspace. Requires apps[]. */
  workspace?: boolean
  /** One entry per app/service. Only used when workspace: true. */
  apps?: WorkspaceApp[]

  project: {
    name: string
    /** Required in single-app mode. Ignored in workspace mode (each app has its own). */
    language: LanguageType
    /** Required in single-app mode. Ignored in workspace mode. */
    framework: FrameworkType
    patterns: DesignPattern[]
  }
  agents: {
    enabled: AgentName[]
    ai_provider: AIProvider
    model: string
    /** NAME of the environment variable holding the API key — never the key itself. */
    api_key_env?: string
    /** Command whose stdout is the API key. Used only if `api_key_env` is unset in the environment. */
    api_key_command?: string
    base_url?: string
    model_overrides?: Partial<Record<AgentName, string>>
  }
  standards: {
    enforce: 'strict' | 'warn' | 'off'
    rules: string[]
  }
  /** AI-assistance attribution. See docs/adr/ADR-001-ai-assistance-attribution.md. */
  attribution?: {
    enabled: boolean
    /** Emit Co-Authored-By so the host UI surfaces agent involvement. */
    coauthor: boolean
    /** Domain used in the synthetic co-author address. */
    coauthor_domain?: string
  }
  reports?: {
    /**
     * Whether per-contributor reports may name people. Aggregate by default:
     * per-developer AI metrics tend to corrupt the dataset they draw from, and
     * naming individuals can trigger works-council/GDPR duties in EU engagements.
     */
    contributor_identity: 'aggregate' | 'pseudonymous' | 'named'
  }
  gates: {
    maxRetries: number
    design_review: GateConfig & { require_adr: boolean }
    /** UX/UI quality gate for the design phase. Optional — loader supplies a default. */
    ux_review?: GateConfig & { require_accessibility: boolean }
    code_standards: GateConfig & { max_lint_errors: number; max_complexity: number }
    test_coverage: GateConfig & {
      minimum_coverage: number
      require_unit_tests: boolean
      require_integration_tests: boolean
    }
    security_scan: GateConfig & { fail_on: SeverityLevel[] }
    /**
     * Adversarial review of planning artifacts (prd/architecture/backlog).
     * Optional — when absent or blocking:false, review is advisory (writes
     * review.md but never blocks). When blocking:true, a review verdict whose
     * severity is in block_on halts phase progression until fixed or bypassed
     * via `aaid gate skip adversarial-review`.
     */
    adversarial_review?: GateConfig & { block_on: SeverityLevel[] }
  }
  gate_phases?: Partial<Record<string, Array<{ gate: GateName; blocking: boolean }>>>
  discovery?: {
    competitor_analysis: boolean
    gtm_strategy: boolean
  }
}

// ---------------------------------------------------------------------------
// Workspace helpers
// ---------------------------------------------------------------------------

/** True when workspace mode is active with at least one app defined. */
export function isWorkspace(config: AaidConfig): boolean {
  return config.workspace === true && Array.isArray(config.apps) && config.apps.length > 0
}

/** Find a named app in the workspace config. Returns undefined for single-app projects. */
export function getApp(config: AaidConfig, name: string): WorkspaceApp | undefined {
  return config.apps?.find(a => a.name === name)
}

/**
 * Resolve the artifact root directory for a given artifact category.
 *
 * - Planning artifacts always live at the workspace root (shared across all apps).
 * - Implementation artifacts live inside the specific app's folder.
 * - In single-app mode, everything lives under `aaid_artifacts/`.
 */
export function resolveArtifactRoot(
  config: AaidConfig,
  category: 'planning' | 'implementation',
  appName?: string,
): string {
  if (!isWorkspace(config)) return 'aaid_artifacts'
  if (category === 'planning') return 'aaid_artifacts'
  if (appName) {
    const app = getApp(config, appName)
    if (app) return `${app.path}/aaid_artifacts`
  }
  return 'aaid_artifacts'
}

// ---------------------------------------------------------------------------
// Label helpers
// ---------------------------------------------------------------------------

/** Returns a human-readable label like "TypeScript (NestJS)" or "Python (Django)". */
export function stackLabel(config: AaidConfig, app?: WorkspaceApp): string {
  const language = app?.language ?? config.project.language
  const framework = app?.framework ?? config.project.framework
  return framework && framework !== 'none'
    ? `${language} (${framework})`
    : language
}

/** Returns the display label for an app in workspace mode. */
export function appLabel(app: WorkspaceApp): string {
  const fw = app.framework && app.framework !== 'none' ? ` (${app.framework})` : ''
  return `${app.name}  ${app.language}${fw}  →  ${app.path}`
}
