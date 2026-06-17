import type { StackStandards } from '../standards-loader.js'

export const laravelStandards: StackStandards = {
  stack: 'laravel',
  rules: {
    naming: {
      files:        'PascalCase for classes (UserController.php), snake_case for migrations',
      controllers:  'PascalCase with Controller suffix (e.g. UserController)',
      models:       'PascalCase singular (e.g. User, not Users)',
      migrations:   'snake_case with timestamp prefix (e.g. 2024_01_01_create_users_table)',
      routes:       'kebab-case URIs (e.g. /user-profiles), snake_case route names',
      blade_files:  'kebab-case (e.g. user-profile.blade.php)',
      constants:    'SCREAMING_SNAKE_CASE',
    },
    banned: [
      { pattern: 'DB::statement($',      reason: 'SQL injection risk — use query builder with bindings' },
      { pattern: 'eval(',                reason: 'Security risk' },
      { pattern: 'extract(',             reason: 'Pollutes scope — use explicit variable assignment' },
      { pattern: '->where(DB::raw(',     reason: 'SQL injection risk — use parameterised queries' },
      { pattern: 'Response::make(',      reason: 'Use response() helper or typed response classes' },
    ],
    required: [
      'PSR-12 coding standard enforced by PHP CS Fixer',
      'Form Requests for all request validation — never validate in controllers',
      'Repository pattern for data access — models are never queried in controllers',
      'Service classes for business logic — fat controllers forbidden',
      'PHP 8.x typed properties and return types on all public methods',
      'Policies for all authorisation — never inline Gate::allows() in controllers',
      'All database queries use parameterised bindings',
    ],
    complexity: {
      max_cyclomatic:    10,
      max_function_lines: 50,
      max_file_lines:    300,
    },
    patterns: {
      preferred: [
        'Repository + Service layer pattern',
        'Form Request classes for validation',
        'Resource classes for API responses',
        'Events + Listeners for side effects',
        'Actions (single-responsibility classes) for complex operations',
      ],
      forbidden: [
        'Fat controllers (>5 public methods or >150 lines)',
        'Business logic in Blade templates',
        'Raw SQL queries without bindings',
        'God models with more than 10 relationships',
      ],
    },
    testing: {
      framework:             'PHPUnit + Pest',
      naming:                '*Test.php in tests/ directory mirroring app/ structure',
      coverage_tool:         'PHPUnit coverage (Xdebug or PCOV)',
      required_per_function: true,
    },
  },
}
