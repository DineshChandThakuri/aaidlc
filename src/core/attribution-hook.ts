import fs from 'fs-extra'
import path from 'node:path'
import type { WorkspaceApp } from '../types/config.types.js'

/**
 * The prepare-commit-msg hook that stamps AI-assistance trailers.
 *
 * Separate from pre-commit because pre-commit cannot modify the commit message.
 * Deliberately silent and always `exit 0`: it runs without a TTY under GUI
 * clients, IDE git panels and scripted commits, so it must never prompt, and a
 * failure to label must never block a commit. Merges, squashes and templates are
 * skipped — those messages are not the author's to annotate.
 *
 * See docs/adr/ADR-001-ai-assistance-attribution.md.
 */
export function buildAttributionHookContent(): string {
  return [
    '#!/bin/sh',
    '# aaid prepare-commit-msg hook — AI-assistance attribution.',
    '# See docs/adr/ADR-001-ai-assistance-attribution.md',
    '',
    'MSG_FILE="$1"',
    'COMMIT_SOURCE="$2"',
    '',
    '# merge/squash: the message is generated, not authored. template: not a real',
    '# commit yet. Leave all of them alone.',
    'case "$COMMIT_SOURCE" in',
    '  merge|squash|template) exit 0 ;;',
    'esac',
    '',
    '# Git hooks run in a minimal shell — npm global bin may not be in PATH.',
    'NPM_PREFIX_RAW="$(npm config get prefix 2>/dev/null)"',
    'if command -v cygpath >/dev/null 2>&1; then',
    '  NPM_BIN="$(cygpath -u "$NPM_PREFIX_RAW")/bin"',
    'else',
    '  NPM_BIN="$NPM_PREFIX_RAW/bin"',
    'fi',
    'export PATH="$NPM_BIN:$PATH"',
    '',
    'cd "$(git rev-parse --show-toplevel)" || exit 0',
    '',
    '# Never fail the commit. No npx fallback: a multi-second download on every',
    '# commit is a worse trade than an unlabelled commit.',
    'if command -v aaid >/dev/null 2>&1; then',
    '  aaid attribute --message-file "$MSG_FILE" || true',
    'fi',
    '',
    'exit 0',
    '',
  ].join('\n')
}

/**
 * Installs the hook into every repo that has a `.git` — the project root for a
 * monorepo, or each service in a polyrepo workspace. Returns how many were written.
 */
export async function installAttributionHook(
  projectRoot: string,
  apps?: WorkspaceApp[]
): Promise<number> {
  const content = buildAttributionHookContent()

  const write = async (gitDir: string): Promise<void> => {
    const hooksDir = path.join(gitDir, 'hooks')
    await fs.ensureDir(hooksDir)
    await fs.outputFile(path.join(hooksDir, 'prepare-commit-msg'), content, { mode: 0o755 })
  }

  const rootGit = path.join(projectRoot, '.git')
  if (await fs.pathExists(rootGit)) {
    await write(rootGit)
    return 1
  }

  if (apps && apps.length > 0) {
    let count = 0
    for (const app of apps) {
      const appGitDir = path.join(path.resolve(projectRoot, app.path), '.git')
      if (!(await fs.pathExists(appGitDir))) continue
      await write(appGitDir)
      count++
    }
    return count
  }

  return 0
}
