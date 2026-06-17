import type { StackStandards } from '../standards-loader.js'

export const typescriptStandards: StackStandards = {
  stack: 'typescript',
  rules: {
    naming: {
      files:       'kebab-case (e.g. user-service.ts)',
      classes:     'PascalCase (e.g. UserService)',
      functions:   'camelCase (e.g. getUserById)',
      constants:   'SCREAMING_SNAKE_CASE (e.g. MAX_RETRY_COUNT)',
      interfaces:  'PascalCase (e.g. UserRepository)',
      types:       'PascalCase (e.g. UserId)',
      enums:       'PascalCase with SCREAMING_SNAKE_CASE members',
    },
    banned: [
      { pattern: ': any',        reason: 'Use unknown or a specific type — any disables type safety' },
      { pattern: '@ts-ignore',   reason: 'Fix the type error instead of suppressing it' },
      { pattern: 'eval(',        reason: 'Security risk — never use eval()' },
      { pattern: 'default export', reason: 'Use named exports only for better refactoring and tree-shaking' },
    ],
    required: [
      'Strict null checks enforced (tsconfig strict: true)',
      'No implicit any — all parameters must be typed',
      'Named exports only — no default exports',
      'Every async function must have try/catch or be called with .catch()',
      'No circular dependencies between modules',
      'Dependency injection over direct instantiation',
      'Repository pattern for all data access',
    ],
    complexity: {
      max_cyclomatic:    10,
      max_function_lines: 50,
      max_file_lines:    300,
    },
    patterns: {
      preferred: [
        'Repository pattern for data access',
        'Factory functions over constructors for stateless objects',
        'Dependency injection via constructor parameters',
        'Result type (success/failure) over thrown exceptions for business errors',
      ],
      forbidden: [
        'God classes exceeding 500 lines',
        'Circular dependencies',
        'Global mutable state',
        'Singleton pattern (prefer DI)',
      ],
    },
    testing: {
      framework:              'Jest or Vitest',
      naming:                 '*.test.ts alongside source file (e.g. user.service.test.ts)',
      coverage_tool:          'c8 or istanbul',
      required_per_function:  true,
    },
  },
}
