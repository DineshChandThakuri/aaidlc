import type { StackStandards } from '../standards-loader.js'

export const reactStandards: StackStandards = {
  stack: 'react',
  rules: {
    naming: {
      files:       'PascalCase for components (UserCard.tsx), kebab-case for utils (format-date.ts)',
      components:  'PascalCase (e.g. UserCard)',
      hooks:       'camelCase with use prefix (e.g. useUserData)',
      contexts:    'PascalCase with Context suffix (e.g. AuthContext)',
      props:       'camelCase, PascalCase for interface name (e.g. UserCardProps)',
      constants:   'SCREAMING_SNAKE_CASE',
    },
    banned: [
      { pattern: 'dangerouslySetInnerHTML', reason: 'XSS risk — sanitise content with DOMPurify first' },
      { pattern: ': any',                  reason: 'Use unknown or specific type' },
      { pattern: 'eval(',                  reason: 'Security risk' },
      { pattern: 'default export',         reason: 'Use named exports — easier refactoring and mocking' },
      { pattern: 'useEffect without deps', reason: 'Always provide a dependency array to avoid infinite loops' },
    ],
    required: [
      'All components are functional — no class components',
      'Custom hooks for all non-trivial state logic',
      'Context + useReducer over prop drilling beyond 2 levels',
      'React.memo for pure components receiving object/array props',
      'All event handlers typed with React.MouseEvent / React.ChangeEvent etc.',
      'No direct DOM manipulation — use refs only',
      'Keys on all list items — never use array index as key on dynamic lists',
    ],
    complexity: {
      max_cyclomatic:    10,
      max_function_lines: 80,
      max_file_lines:    400,
    },
    patterns: {
      preferred: [
        'Container / presentational component split',
        'Custom hooks for data fetching (useQuery or custom)',
        'Context API with useReducer for global state',
        'Composition over inheritance',
      ],
      forbidden: [
        'Class components',
        'Direct state mutation',
        'String refs',
        'God components (>400 lines)',
      ],
    },
    testing: {
      framework:             'Jest + React Testing Library',
      naming:                '*.test.tsx alongside component (e.g. UserCard.test.tsx)',
      coverage_tool:         'c8 or istanbul',
      required_per_function: true,
    },
  },
}
