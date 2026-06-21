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
      const raw = execSync('git diff --cached --name-only', {
        encoding: 'utf8',
        cwd,
        stdio: ['pipe', 'pipe', 'pipe'],
      }).trim()
      if (!raw) return []
      const files = raw
        .split('\n')
        .map(f => path.join(cwd, f.trim()))
        .filter(f => fs.existsSync(f))
      const byExt = extensions && extensions.length > 0
        ? files.filter(f => extensions.some(ext => f.endsWith(ext)))
        : files
      if (!appPath) return byExt
      // In workspace mode, filter to only files inside the given app folder.
      // appPath is relative (e.g. "./frontend"); normalise to absolute for comparison.
      const absAppPath = path.resolve(cwd, appPath)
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
