import type { StackStandards } from '../standards-loader.js'

export const javaStandards: StackStandards = {
  stack: 'java',
  rules: {
    naming: {
      files:       'PascalCase matching class name (e.g. UserService.java)',
      classes:     'PascalCase (e.g. UserService)',
      interfaces:  'PascalCase, no I prefix (e.g. UserRepository)',
      methods:     'camelCase (e.g. getUserById)',
      constants:   'SCREAMING_SNAKE_CASE (e.g. MAX_RETRY_COUNT)',
      packages:    'all lowercase, reverse domain (e.g. com.company.users)',
      variables:   'camelCase',
    },
    banned: [
      { pattern: 'System.out.print',  reason: 'Use SLF4J logger — System.out is not configurable' },
      { pattern: 'Runtime().exec(',   reason: 'Security risk — OS command injection vector' },
      { pattern: 'new Date()',        reason: 'Use java.time (LocalDate, ZonedDateTime) instead' },
      { pattern: 'printStackTrace()', reason: 'Use logger.error() with exception parameter' },
      { pattern: 'catch (Exception ', reason: 'Catch specific exceptions — avoid broad Exception catch' },
    ],
    required: [
      'Google Java Style Guide enforced by Checkstyle',
      'SLF4J for all logging — no System.out, no java.util.logging',
      'Constructor injection only — no field injection (@Autowired on fields)',
      'Final fields for all injected dependencies',
      'All public APIs documented with Javadoc',
      'java.time for all date/time operations — no java.util.Date',
      'Optional<T> for nullable return types — never return null from public methods',
      'Records for immutable data transfer objects (Java 16+)',
    ],
    complexity: {
      max_cyclomatic:    10,
      max_function_lines: 50,
      max_file_lines:    400,
    },
    patterns: {
      preferred: [
        'Layered architecture: Controller → Service → Repository',
        'Constructor injection for all Spring beans',
        'Repository pattern using Spring Data JPA',
        'DTOs with MapStruct for layer boundary mapping',
        'Specification pattern for complex queries',
      ],
      forbidden: [
        'Field injection (@Autowired on fields)',
        'Service locator pattern',
        'God classes (>400 lines, >10 public methods)',
        'Static mutable state',
        'Checked exceptions in public APIs (use RuntimeException hierarchy)',
      ],
    },
    testing: {
      framework:             'JUnit 5 + Mockito + AssertJ',
      naming:                '*Test.java alongside source class (e.g. UserServiceTest.java)',
      coverage_tool:         'JaCoCo',
      required_per_function: true,
    },
  },
}
