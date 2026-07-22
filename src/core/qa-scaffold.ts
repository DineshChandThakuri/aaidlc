import fs from 'fs-extra'
import path from 'path'

// ---------------------------------------------------------------------------
// Scaffolds the QA automation suite (`aaid qa-automation setup`).
// Convention (also written into the suite README): folders = features (stable),
// tags = stories/TCs (traceability). Never overwrites existing files.
// ---------------------------------------------------------------------------

const PKG_JSON = (dir: string): string => `{
  "name": "${dir}",
  "private": true,
  "scripts": {
    "test": "playwright test",
    "test:smoke": "playwright test --grep @smoke",
    "report": "playwright show-report reports/html"
  },
  "devDependencies": {
    "@playwright/test": "^1.50.0"
  }
}
`

const PW_CONFIG = `import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  retries: process.env.CI ? 1 : 0,
  reporter: [
    ['html', { outputFolder: 'reports/html', open: 'never' }],
    ['json', { outputFile: 'reports/last-run.json' }],
    ['list'],
  ],
  use: {
    baseURL: process.env.BASE_URL || 'http://localhost:3000',
    trace: 'on-first-retry',
  },
  projects: [
    { name: 'e2e', testDir: './tests/e2e', use: { ...devices['Desktop Chrome'] } },
    { name: 'api', testDir: './tests/api' },
  ],
})
`

const ENV_EXAMPLE = `# QA automation environment — copy to .env and fill in
BASE_URL=http://localhost:3000
# Test account (never a real user) — [SECRET] keep out of git
TEST_USER_EMAIL=qa-user@example.com
TEST_USER_PASSWORD=change-me
`

const GITIGNORE = `node_modules/
reports/
test-results/
.env
`

const SMOKE_SPEC = `import { test, expect } from '@playwright/test'

// Critical-path checks only. Tag @smoke — CI runs these on every PR.
test('app is up and serves the home page', { tag: ['@smoke', '@P1'] }, async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveTitle(/.+/)
})
`

const EXAMPLE_SPEC = `import { test } from '@playwright/test'

// EXAMPLE — the tagging convention every spec must follow.
// One test() per test case from the story's test-plan.md:
//   tag: ['@STORY-<id>', '@TC-<n>', '@P1']    (+ '@smoke' for critical-path happy TCs)
// Folder = feature (e.g. tests/e2e/profile/) · tags = story/TC traceability.
// \`aaid qa-automation status\` and \`run --story\` work by scanning these tags.

test.skip('example — replace with a real flow via /aaid-automate', async () => {
  // /aaid-automate generates real, tagged specs here from the story's test plan.
})
`

const BASE_PAGE = `import type { Page } from '@playwright/test'

// Base for all page objects. One page object per screen/feature area,
// placed in pages/<feature>/ mirroring tests/e2e/<feature>/.
export abstract class BasePage {
  constructor(protected readonly page: Page) {}

  async goto(path: string): Promise<void> {
    await this.page.goto(path)
  }
}
`

const AUTH_FIXTURE = `import { test as base } from '@playwright/test'

// Logged-in fixture stub — wire to your app's real auth flow.
// Usage: import { test } from '../fixtures/auth.fixture'
export const test = base.extend({
  loggedInPage: async ({ page }, use) => {
    // TODO: perform login with TEST_USER_EMAIL / TEST_USER_PASSWORD
    // await page.goto('/login'); ...
    await use(page)
  },
})
export { expect } from '@playwright/test'
`

const TEST_DATA = `// Central test data. Prefer factories over fixtures-by-copy.
export const users = {
  standard: {
    email: process.env.TEST_USER_EMAIL ?? 'qa-user@example.com',
    password: process.env.TEST_USER_PASSWORD ?? 'change-me',
  },
}
`

const SUITE_README = (dir: string): string => `# ${dir} — QA automation suite

Managed by **aaidlc** (\`aaid qa-automation …\` + \`/aaid-automate\` in chat).

## Conventions (agents and humans both follow these)

**Folders = features. Tags = stories.**
- Specs live in \`tests/e2e/<feature>/<flow>.spec.ts\` — the feature folder is permanent (\`auth/\`, \`profile/\`), derived from the story's epic.
- Every \`test()\` is one test case (TC) from the story's \`test-plan.md\`, tagged:
  \`{ tag: ['@STORY-014', '@TC-3', '@P1'] }\` — plus \`'@smoke'\` for critical-path happy cases.
- Traceability and scoped runs work by these tags: \`aaid qa-automation run --story STORY-014\`, \`aaid qa-automation status\`.

**Page objects** mirror the feature folders in \`pages/<feature>/\`; shared UI in \`pages/components/\`. Reuse before creating.

**API tests** go in \`tests/api/\` (per-service subfolders in a workspace).

## Running
\`\`\`
npm test                 # everything
npm run test:smoke       # @smoke only (what CI runs on PRs)
aaid qa-automation run --story STORY-014
\`\`\`

Set \`BASE_URL\` (and test credentials) in \`.env\` — the app must be running.
`

const CI_WORKFLOW = (dir: string): string => `name: qa-e2e

on:
  pull_request:
    branches: [main]
  push:
    branches: [main]

jobs:
  e2e:
    runs-on: ubuntu-latest
    defaults:
      run:
        working-directory: ${dir}
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - run: npm install
      - run: npx playwright install --with-deps chromium
      - name: Run smoke (PR) or full suite (main)
        env:
          BASE_URL: \${{ vars.QA_BASE_URL }}
        run: |
          if [ "\${{ github.event_name }}" = "pull_request" ]; then
            npx playwright test --grep "@smoke"
          else
            npx playwright test
          fi
      - uses: actions/upload-artifact@v4
        if: always()
        with:
          name: playwright-report
          path: ${dir}/reports/
`

export interface ScaffoldResult {
  created: string[]
  skipped: string[]
}

/** Write the suite skeleton. Never overwrites — existing files are reported as skipped. */
export async function scaffoldQaSuite(projectRoot: string, dir: string): Promise<ScaffoldResult> {
  const root = path.join(projectRoot, dir)
  const files: Array<[string, string]> = [
    ['package.json', PKG_JSON(dir)],
    ['playwright.config.ts', PW_CONFIG],
    ['.env.example', ENV_EXAMPLE],
    ['.gitignore', GITIGNORE],
    ['README.md', SUITE_README(dir)],
    ['tests/e2e/smoke.spec.ts', SMOKE_SPEC],
    ['tests/e2e/example.spec.ts', EXAMPLE_SPEC],
    ['pages/base.page.ts', BASE_PAGE],
    ['fixtures/auth.fixture.ts', AUTH_FIXTURE],
    ['fixtures/test-data.ts', TEST_DATA],
  ]

  const created: string[] = []
  const skipped: string[] = []
  for (const [rel, content] of files) {
    const p = path.join(root, rel)
    if (await fs.pathExists(p)) { skipped.push(rel); continue }
    await fs.outputFile(p, content, 'utf8')
    created.push(rel)
  }
  await fs.ensureDir(path.join(root, 'tests', 'api'))
  await fs.ensureDir(path.join(root, 'pages', 'components'))
  await fs.ensureDir(path.join(root, 'utils'))
  return { created, skipped }
}

/** Write the CI workflow (skipped if present). */
export async function writeCiWorkflow(projectRoot: string, dir: string): Promise<boolean> {
  const p = path.join(projectRoot, '.github', 'workflows', 'qa-e2e.yml')
  if (await fs.pathExists(p)) return false
  await fs.outputFile(p, CI_WORKFLOW(dir), 'utf8')
  return true
}

/**
 * Register the suite as a workspace app so gates/hooks route to it.
 * Text-level insert after the `apps:` line to avoid reformatting the user's YAML.
 */
export async function registerWorkspaceApp(
  projectRoot: string,
  dir: string
): Promise<'added' | 'exists' | 'not-workspace' | 'failed'> {
  const cfgPath = path.join(projectRoot, 'aaid.config.yaml')
  if (!(await fs.pathExists(cfgPath))) return 'failed'
  const raw = await fs.readFile(cfgPath, 'utf8')
  if (!/^\s*workspace:\s*true/m.test(raw)) return 'not-workspace'
  if (new RegExp(`name:\\s*["']?${dir}["']?\\s*$`, 'm').test(raw)) return 'exists'
  const m = /^apps:[ \t]*$/m.exec(raw)
  if (!m) return 'failed'
  const insertAt = m.index + m[0].length
  const entry = `\n  - name: "${dir}"\n    path: "./${dir}"\n    language: "typescript"\n    framework: "none"`
  await fs.writeFile(cfgPath, raw.slice(0, insertAt) + entry + raw.slice(insertAt), 'utf8')
  return 'added'
}

/** Ensure .mcp.json wires the Playwright MCP server so chat can drive a browser. */
export async function ensureMcpConfig(projectRoot: string): Promise<'added' | 'exists' | 'failed'> {
  const p = path.join(projectRoot, '.mcp.json')
  let json: { mcpServers?: Record<string, unknown> } = {}
  if (await fs.pathExists(p)) {
    try {
      json = JSON.parse(await fs.readFile(p, 'utf8')) as { mcpServers?: Record<string, unknown> }
    } catch {
      return 'failed'
    }
  }
  json.mcpServers = json.mcpServers ?? {}
  if (json.mcpServers['playwright']) return 'exists'
  json.mcpServers['playwright'] = { command: 'npx', args: ['@playwright/mcp@latest'] }
  await fs.writeFile(p, JSON.stringify(json, null, 2) + '\n', 'utf8')
  return 'added'
}
