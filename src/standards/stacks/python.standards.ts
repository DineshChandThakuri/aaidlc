import type { StackStandards } from '../standards-loader.js'

export const pythonStandards: StackStandards = {
  stack: 'python',
  rules: {
    naming: {
      files:     'snake_case (e.g. user_service.py)',
      classes:   'PascalCase (e.g. UserService)',
      functions: 'snake_case (e.g. get_user_by_id)',
      constants: 'SCREAMING_SNAKE_CASE (e.g. MAX_RETRY_COUNT)',
      modules:   'snake_case',
      packages:  'snake_case, short, no underscores preferred',
    },
    banned: [
      { pattern: 'eval(',    reason: 'Security risk — never use eval()' },
      { pattern: 'exec(',    reason: 'Security risk — never use exec()' },
      { pattern: 'print(',   reason: 'Use logging module in production code' },
      { pattern: 'import *', reason: 'Explicit imports only — wildcard imports pollute namespace' },
      { pattern: 'assert ',  reason: 'Do not use assert for runtime validation — it can be disabled with -O flag' },
    ],
    required: [
      'Type hints on all function signatures (Python 3.10+ union syntax)',
      'Pydantic models for all data validation at system boundaries',
      'Dependency injection via function parameters — avoid module-level state',
      'Context managers (with statement) for all file and DB operations',
      'All exceptions caught by specific type — never bare except:',
      'Ruff for linting, Black for formatting — both enforced in CI',
      'Docstrings on all public functions (Google style)',
    ],
    complexity: {
      max_cyclomatic:    10,
      max_function_lines: 50,
      max_file_lines:    300,
    },
    patterns: {
      preferred: [
        'Repository pattern for data access',
        'Dependency injection via FastAPI Depends() or explicit parameters',
        'Pydantic schemas for request/response validation',
        'Result pattern using dataclasses over raising exceptions for business errors',
      ],
      forbidden: [
        'Global mutable state (module-level lists, dicts)',
        'Mutable default arguments in function signatures',
        'God classes exceeding 300 lines',
        'Circular imports',
      ],
    },
    testing: {
      framework:             'pytest + pytest-asyncio',
      naming:                'test_*.py or *_test.py alongside source file',
      coverage_tool:         'pytest-cov',
      required_per_function: true,
    },
  },
}
