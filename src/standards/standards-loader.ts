import type { StackType } from '../types/config.types.js'
import { typescriptStandards } from './stacks/typescript.standards.js'
import { reactStandards } from './stacks/react.standards.js'
import { vueStandards } from './stacks/vue.standards.js'
import { pythonStandards } from './stacks/python.standards.js'
import { laravelStandards } from './stacks/laravel.standards.js'
import { javaStandards } from './stacks/java.standards.js'

export interface StackStandards {
  stack: StackType
  rules: {
    naming: Record<string, string>
    banned: Array<{ pattern: string; reason: string }>
    required: string[]
    complexity: { max_cyclomatic: number; max_function_lines: number; max_file_lines: number }
    patterns: { preferred: string[]; forbidden: string[] }
    testing: { framework: string; naming: string; coverage_tool: string; required_per_function: boolean }
  }
}

const STANDARDS_MAP: Record<StackType, StackStandards> = {
  typescript: typescriptStandards,
  react:      reactStandards,
  vue:        vueStandards,
  python:     pythonStandards,
  laravel:    laravelStandards,
  java:       javaStandards,
}

export function loadStandards(stack: StackType): StackStandards {
  const standards = STANDARDS_MAP[stack]
  if (!standards) throw new Error(`No standards defined for stack: ${stack}`)
  return standards
}

export function formatStandardsForPrompt(standards: StackStandards): string {
  const { rules } = standards
  return `
Naming conventions:
${Object.entries(rules.naming).map(([k, v]) => `  - ${k}: ${v}`).join('\n')}

Banned patterns:
${rules.banned.map(b => `  - ${b.pattern}: ${b.reason}`).join('\n')}

Required practices:
${rules.required.map(r => `  - ${r}`).join('\n')}

Complexity limits:
  - Max cyclomatic complexity: ${rules.complexity.max_cyclomatic}
  - Max function lines: ${rules.complexity.max_function_lines}
  - Max file lines: ${rules.complexity.max_file_lines}

Testing:
  - Framework: ${rules.testing.framework}
  - Test file naming: ${rules.testing.naming}
  - Required per function: ${rules.testing.required_per_function}
`.trim()
}
