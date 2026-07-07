import { execSync } from 'child_process'
import fs from 'fs-extra'
import path from 'path'
import type { ContextEnvelope } from '../types/agent.types.js'
import type { AaidConfig } from '../types/config.types.js'
import type { GateResult, GateEvidence } from '../types/gate.types.js'

export abstract class BaseGate {
  abstract readonly name: string
  abstract readonly description: string

  abstract check(context: ContextEnvelope, config: AaidConfig, staged?: boolean, appPath?: string): Promise<GateResult>

  /**
   * Returns absolute paths of git-staged files, optionally filtered by extension.
   * Pass appPath (e.g. "./frontend") to scope to a single workspace app.
   * Returns [] if not in a git repo or nothing is staged.
   */
  protected async getStagedFiles(extensions?: string[], appPath?: string): Promise<string[]> {
    try {
      const cwd = process.cwd()
      // `git diff --cached --name-only` prints paths relative to the REPO ROOT,
      // not to cwd — so resolve them against the repo root. Joining against cwd
      // breaks whenever a commit runs from a subdirectory (or a nested project
      // layout): every staged path resolves wrong, gets dropped by existsSync,
      // and the gate silently passes on an empty set (fails open).
      const root = execSync('git rev-parse --show-toplevel', {
        encoding: 'utf8',
        cwd,
        stdio: ['pipe', 'pipe', 'pipe'],
      }).trim()

      const raw = execSync('git diff --cached --name-only', {
        encoding: 'utf8',
        cwd,
        stdio: ['pipe', 'pipe', 'pipe'],
      }).trim()
      if (!raw) return []
      const files = raw
        .split('\n')
        .map(f => path.resolve(root, f.trim()))
        .filter(f => fs.existsSync(f))
      const byExt = extensions && extensions.length > 0
        ? files.filter(f => extensions.some(ext => f.endsWith(ext)))
        : files
      if (!appPath) return byExt
      // Workspace scoping. Two topologies:
      //  • Polyrepo — the service has its own .git, so the repo root already IS
      //    the app dir; every staged file belongs to the app, so don't re-filter.
      //  • Monorepo — one .git at the workspace root; scope to <root>/<appPath>.
      const normApp     = appPath.replace(/^\.\//, '').replace(/[\\/]+$/, '').replace(/\\/g, '/')
      const rootPosix   = root.replace(/\\/g, '/').replace(/\/+$/, '')
      const isAppOwnRepo = rootPosix === normApp || rootPosix.endsWith('/' + normApp)
      if (isAppOwnRepo) return byExt
      const absAppPath = path.resolve(root, normApp)
      return byExt.filter(f => f.startsWith(absAppPath + path.sep) || f === absAppPath)
    } catch {
      return []
    }
  }

  protected pass(evidence: GateEvidence[]): GateResult {
    return {
      gate:      this.name,
      passed:    true,
      blocking:  true,
      timestamp: new Date().toISOString(),
      evidence,
    }
  }

  protected fail(reason: string, evidence: GateEvidence[], remediations: string[]): GateResult {
    return {
      gate:        this.name,
      passed:      false,
      blocking:    true,
      timestamp:   new Date().toISOString(),
      evidence,
      reason,
      remediations,
    }
  }
}
