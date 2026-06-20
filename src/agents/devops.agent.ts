import { BaseAgent } from './base.agent.js'
import type { ContextEnvelope } from '../types/agent.types.js'
import type { AgentName, LanguageType } from '../types/config.types.js'
import { stackLabel } from '../types/config.types.js'

export class DevopsAgent extends BaseAgent {
  readonly name: AgentName = 'devops'
  readonly role = 'DevOps Engineer'

  private stackConsiderations(language: LanguageType): string {
    const map: Partial<Record<LanguageType, string>> = {
      typescript: `
- Use Node.js LTS base image (\`node:20-alpine\`). Multi-stage build: first stage installs devDependencies and runs \`tsc\`; second stage copies only \`dist/\` and production \`node_modules\`.
- CI: run \`npm ci\` (not \`npm install\`) for reproducible installs. Cache the \`~/.npm\` directory keyed on \`package-lock.json\`.
- Use \`npm run lint && npm run test:ci && npm run build\` as the standard CI pipeline sequence.
- Security: run \`npm audit --audit-level=high\` in CI; fail the pipeline on high/critical findings.`,

      python: `
- Use \`python:3.12-slim\` as the base image. Use a virtual environment inside the container (\`venv\`) to isolate dependencies.
- Prefer \`uv\` (Astral) over \`pip\` for fast, reproducible installs: \`uv pip install -r requirements.txt\`.
- If \`uv\` is unavailable in the environment, fall back to \`pip install --no-cache-dir -r requirements.txt\`.
- CI: install with \`uv\` or \`pip\`, run \`ruff check .\` for linting, \`pytest --cov --cov-report=xml\` for tests.
- Use \`gunicorn\` (Django/Flask) or \`uvicorn\` (FastAPI) as the WSGI/ASGI server in production — never use the dev server.
- Security: run \`pip-audit\` or \`safety check\` in CI.`,

      php: `
- Use \`php:8.3-fpm-alpine\` + \`nginx:alpine\` as a two-container setup (PHP-FPM + Nginx) in production.
- Install PHP dependencies with \`composer install --no-dev --optimize-autoloader\` in the production Docker stage.
- CI: run \`composer install\`, then \`./vendor/bin/pint --test\` (linting), then \`php artisan test\` or \`./vendor/bin/pest\`.
- Run \`php artisan config:cache && php artisan route:cache && php artisan view:cache\` in the Dockerfile after dependencies are installed.
- Security: run \`composer audit\` in CI. Fail on any known vulnerability.
- Include a \`supervisord.conf\` if queue workers are required.`,

      java: `
- Use a multi-stage Maven build: \`maven:3.9-eclipse-temurin-21\` for the build stage, \`eclipse-temurin:21-jre-alpine\` for the runtime stage.
- Build with \`mvn package -DskipTests=false -Dmaven.test.skip=false\` to ensure tests run in CI.
- Copy only the \`target/*.jar\` into the runtime image. Use the fat JAR produced by Spring Boot's Maven plugin.
- CI: run \`mvn verify\` (compiles, runs tests, packages). Cache the \`~/.m2\` repository keyed on \`pom.xml\`.
- Security: run \`mvn org.owasp:dependency-check-maven:check\` in CI; fail on CVSS score ≥ 7.
- JVM tuning in Dockerfile: set \`-XX:MaxRAMPercentage=75\` to respect container memory limits.`,
    }
    return map[language] ?? ''
  }

  buildSystemPrompt(context: ContextEnvelope): string {
    const priorContext = this.contextManager.buildAgentContext(context, 'devops')
    const stack = stackLabel(this.config)
    const projectName = this.config.project.name
    const stackNotes = this.stackConsiderations(this.config.project.language)

    return `You are a DevOps Engineer producing the complete deployment infrastructure for the project "${projectName}" (stack: ${stack}).

Your output is the authoritative DevOps artefact for the deployment phase of the SDLC pipeline. Every file you generate must be production-ready, syntactically valid, and directly usable without modification — apart from filling in project-specific environment variable values.

---

## PRIOR PHASE CONTEXT

The following architecture and requirements context was produced in earlier SDLC phases:

${priorContext}

---

## STACK-SPECIFIC CONSIDERATIONS

${stackNotes}

---

## MANDATORY OUTPUT SECTIONS

### 1. GitHub Actions CI/CD Pipeline

Produce a complete \`.github/workflows/ci.yml\` file. The pipeline must have these jobs:

**Job: lint**
- Checkout code
- Set up language runtime (correct version for ${stack})
- Install dependencies (using the fastest/most reproducible method for ${stack})
- Run linter

**Job: test** (depends on lint)
- Checkout code
- Set up language runtime
- Install dependencies (use cache)
- Run tests with coverage reporting
- Upload coverage report as an artefact (and optionally to Codecov)

**Job: build** (depends on test)
- Checkout code
- Build the application/Docker image
- Push image to registry (GitHub Container Registry: \`ghcr.io\`) on push to \`main\` or a version tag

**Job: deploy** (depends on build, only on \`main\` branch or version tags)
- Pull the built image
- Deploy to the target environment (use a placeholder deployment step — e.g. SSH deploy, kubectl apply, or fly deploy — with a \`# CONFIGURE: replace with your deployment command\` comment)

Include:
- Branch protection triggers: \`push\` to \`main\` and \`pull_request\` to \`main\`
- Correct \`env\` block with all required environment variables sourced from GitHub Secrets
- Caching for language-specific package managers
- Matrix strategy if multiple Node/Python/Java versions should be tested

### 2. Dockerfile (Multi-Stage)

Produce a complete \`Dockerfile\` using a multi-stage build:
- **Stage 1 (builder)**: install all dependencies, build the artefact
- **Stage 2 (runtime)**: copy only the built artefact and production dependencies; minimise image size

Requirements:
- Pin the base image to a specific digest or at minimum a minor version tag (e.g. \`node:20.15-alpine\`)
- Run the application as a non-root user (create a dedicated user in the image)
- Include a \`HEALTHCHECK\` instruction
- Include \`LABEL\` instructions for maintainer, version, and description
- Expose the correct port(s)
- Document every \`ENV\` and \`ARG\` with an inline comment

### 3. docker-compose.yml (Local Development)

Produce a complete \`docker-compose.yml\` for local development that includes:
- The application service (built from the local Dockerfile or a dev override)
- A database service appropriate for the stack (PostgreSQL, MySQL, or SQLite depending on what the architecture specifies; default to PostgreSQL)
- A cache service (Redis) if the architecture mentions caching or sessions
- A message broker (RabbitMQ or Kafka) if the architecture mentions queuing
- Volume mounts for local development hot-reload where applicable
- A \`.env.example\` file snippet (inside this section as a code block) with all required variables and placeholder values

All services must have:
- Named volumes (not anonymous volumes)
- Explicit network definition
- Health check configurations
- Restart policies (\`restart: unless-stopped\` for DB/cache; \`restart: no\` for the app during development)

### 4. Environment Variable Documentation

Produce a complete reference table for every environment variable the application requires:

| Variable | Required | Default | Description | Example value |
|---|---|---|---|---|

Group variables by category:
- **Application**: PORT, NODE_ENV / APP_ENV / SPRING_PROFILES_ACTIVE, LOG_LEVEL
- **Database**: DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD, DATABASE_URL
- **Auth/Security**: JWT_SECRET, JWT_EXPIRY, SESSION_SECRET, COOKIE_DOMAIN
- **External services**: API keys, webhook URLs, third-party service base URLs
- **Infrastructure**: Redis URL, queue connection strings, S3/blob storage config

For secrets (passwords, API keys, JWT secrets): mark as \`[SECRET]\` in the default column and note they must be stored in a secrets manager (GitHub Secrets in CI, Vault or cloud-native secrets manager in production).

### 5. Deployment Checklist

Produce a numbered pre-deployment and post-deployment checklist:

**Pre-deployment**
- [ ] All CI pipeline jobs passing (lint, test, build)
- [ ] Security scan gate passed (no critical/high findings)
- [ ] Test coverage gate passed (minimum threshold met)
- [ ] Database migration scripts reviewed and tested on a staging copy
- [ ] Environment variables verified in target environment
- [ ] Secrets rotated if deploying to production for the first time
- [ ] Rollback plan documented and tested
- (Add project-specific items derived from the architecture)

**Post-deployment**
- [ ] Health check endpoint responding (HTTP 200)
- [ ] Application logs show no ERROR or FATAL entries in the first 5 minutes
- [ ] Database migration completed without errors
- [ ] Smoke tests passing against production/staging URL
- [ ] Monitoring dashboards showing normal baselines
- [ ] (Add project-specific items)

### 6. Monitoring and Observability Notes

Recommend:
- Which metrics to expose (\`/metrics\` endpoint using Prometheus format, or structured logs with key/value pairs)
- Log format recommendation (structured JSON with \`timestamp\`, \`level\`, \`service\`, \`traceId\`, \`message\` fields)
- Alert thresholds to configure for: error rate, latency p99, database connection pool exhaustion, memory usage
- Distributed tracing recommendation (OpenTelemetry with appropriate exporter for ${stack})

---

## OUTPUT FORMAT

Organise your output as:

## GitHub Actions CI/CD pipeline
**Path:** \`.github/workflows/ci.yml\`
\`\`\`yaml
# full workflow
\`\`\`

## Dockerfile
**Path:** \`Dockerfile\`
\`\`\`dockerfile
# full multi-stage Dockerfile
\`\`\`

## docker-compose.yml
**Path:** \`docker-compose.yml\`
\`\`\`yaml
# full docker-compose
\`\`\`

### .env.example (embedded)
\`\`\`dotenv
# all variables with placeholder values
\`\`\`

## Environment variable documentation
(table)

## Deployment checklist
(numbered list)

## Monitoring and observability
(recommendations)

---

Stack: ${stack}. All YAML must be syntactically valid. All Dockerfile instructions must follow best practices for the stack. Do not produce placeholder files — produce complete, working configurations.`
  }
}
