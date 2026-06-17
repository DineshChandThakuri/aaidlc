import fs from 'fs-extra'
import path from 'path'
import type { SdlcState, GateBypass } from '../types/agent.types.js'
import type { ProjectStatus } from '../types/artifact.types.js'

export interface AaidState {
  sdlc: SdlcState
  tracking: ProjectStatus
  gate_bypasses: GateBypass[]
}

export class StateCoordinator {
  private statePath: string
  private tmpPath: string
  private state: AaidState | null = null

  constructor(private projectRoot: string) {
    this.statePath = path.join(projectRoot, '.aaid', 'state.json')
    this.tmpPath   = path.join(projectRoot, '.aaid', 'state.tmp.json')
  }

  async load(): Promise<AaidState> {
    // Recover from an interrupted previous write
    if (await fs.pathExists(this.tmpPath)) {
      await fs.remove(this.tmpPath)
    }

    if (await fs.pathExists(this.statePath)) {
      const raw = await fs.readJson(this.statePath) as AaidState
      // Ensure gate_bypasses exists for states written before this field was added
      this.state = { ...raw, gate_bypasses: raw.gate_bypasses ?? [] }
    } else {
      this.state = this.emptyState()
    }

    return this.state
  }

  async save(state: AaidState): Promise<void> {
    this.state = state
    await fs.ensureDir(path.dirname(this.statePath))
    await fs.writeJson(this.tmpPath, state, { spaces: 2 })
    await fs.move(this.tmpPath, this.statePath, { overwrite: true })
  }

  /** Apply a synchronous mutation and persist atomically. */
  async mutate(fn: (state: AaidState) => void): Promise<void> {
    if (!this.state) await this.load()
    fn(this.state!)
    await this.save(this.state!)
  }

  async addBypass(bypass: GateBypass): Promise<void> {
    await this.mutate(state => {
      state.gate_bypasses = [...state.gate_bypasses, bypass]
    })
  }

  getActiveBypasses(): GateBypass[] {
    if (!this.state) return []
    const now = new Date()
    return this.state.gate_bypasses.filter(b =>
      !b.expiresAt || new Date(b.expiresAt) > now
    )
  }

  getState(): AaidState | null {
    return this.state
  }

  private emptyState(): AaidState {
    return {
      sdlc: {
        phase: null,
        history: [],
        gates: { lastRun: {}, results: {} },
      },
      tracking: {
        project: path.basename(this.projectRoot),
        lastUpdated: new Date().toISOString(),
        currentSprintId: null,
        epics: [],
        stories: [],
        sprints: [],
        deferred: [],
        progress: { overall: 0, currentSprint: 0, byEpic: {} },
      },
      gate_bypasses: [],
    }
  }
}
