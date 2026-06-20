import { execSync } from 'child_process'
import fs from 'fs-extra'
import path from 'path'
import type { ContextEnvelope } from '../types/agent.types.js'
import type { AaidConfig } from '../types/config.types.js'
import type { GateResult, GateEvidence } from '../types/gate.types.js'

export abstract class BaseGate {
  abstract readonly name: string
  abstract readonly description: string

  abstract check(context: ContextEnvelope, config: AaidConfig, staged?: boolean): Promise<GateResult>

  /**
   * Returns absolute paths of git-staged files, optionally filtered by extension.
   * Returns [] if not in a git repo or nothing is staged.
   */
  protected async getStagedFiles(extensions?: string[]): Promise<string[]> {
    try {
      const raw = execSync('git diff --cached --name-only', {
        encoding: 'utf8',
        cwd: process.cwd(),
        stdio: ['pipe', 'pipe', 'pipe'],
      }).trim()
      if (!raw) return []
      const files = raw
        .split('\n')
        .map(f => path.join(process.cwd(), f.trim()))
        .filter(f => fs.existsSync(f))
      if (!extensions || extensions.length === 0) return files
      return files.filter(f => extensions.some(ext => f.endsWith(ext)))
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
