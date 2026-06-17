import type { StackStandards } from '../standards-loader.js'

export const vueStandards: StackStandards = {
  stack: 'vue',
  rules: {
    naming: {
      files:       'PascalCase for components (UserCard.vue), kebab-case for composables (use-user.ts)',
      components:  'PascalCase in script, kebab-case in templates (e.g. <user-card>)',
      composables: 'camelCase with use prefix (e.g. useUserData)',
      props:       'camelCase in script, kebab-case in templates',
      emits:       'kebab-case (e.g. update:modelValue)',
      constants:   'SCREAMING_SNAKE_CASE',
    },
    banned: [
      { pattern: 'v-html',       reason: 'XSS risk — sanitise content with DOMPurify first' },
      { pattern: ': any',        reason: 'Use unknown or a specific type' },
      { pattern: 'eval(',        reason: 'Security risk' },
      { pattern: 'this.$parent', reason: 'Use props/emit or provide/inject instead' },
      { pattern: 'this.$refs.',  reason: 'Use template refs with defineExpose in Composition API' },
    ],
    required: [
      'Composition API only — Options API forbidden in new code',
      'defineProps and defineEmits with TypeScript types',
      'Composables for all reusable stateful logic',
      'Pinia for global state — no Vuex',
      'All async operations in composables — not directly in setup()',
      'Single root element per component or use fragment syntax',
    ],
    complexity: {
      max_cyclomatic:    10,
      max_function_lines: 80,
      max_file_lines:    400,
    },
    patterns: {
      preferred: [
        'Composables for data fetching and business logic',
        'Provide/inject for deep dependency injection',
        'Pinia stores with clear action / state / getter separation',
        'Scoped styles per component',
      ],
      forbidden: [
        'Options API',
        'Vuex',
        'Mutating props directly',
        'God components (>400 lines)',
      ],
    },
    testing: {
      framework:             'Vitest + Vue Test Utils',
      naming:                '*.test.ts alongside component (e.g. UserCard.test.ts)',
      coverage_tool:         'c8',
      required_per_function: true,
    },
  },
}
