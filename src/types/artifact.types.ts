export type ArtifactKind =
  | 'requirements' | 'project-plan' | 'roadmap' | 'brd' | 'prd' | 'srs'
  | 'design' | 'architecture' | 'adr' | 'competitor-analysis' | 'gtm'
  | 'backlog' | 'sprint' | 'epic' | 'story' | 'daily-log'
  | 'changelog' | 'deferred'
  // Homes for the non-PM agents. Before 1.15.0 these agents produced output that
  // was recorded in state history and never written to disk.
  | 'test-strategy' | 'threat-model' | 'code-review' | 'documentation' | 'deployment'

export type ArtifactCategory = 'planning' | 'implementation'

export interface ArtifactMeta {
  kind: ArtifactKind
  category: ArtifactCategory
  path: string
  createdAt: string
  updatedAt: string
  generatedBy: string
}

export type ItemStatus = 'backlog' | 'in-progress' | 'in-review' | 'done' | 'blocked' | 'deferred'

export interface Epic {
  id: string
  title: string
  description: string
  status: ItemStatus
  storyIds: string[]
  createdAt: string
  updatedAt: string
}

export interface Story {
  id: string
  epicId: string
  title: string
  asA: string
  iWant: string
  soThat: string
  acceptanceCriteria: string[]
  status: ItemStatus
  storyPoints?: number
  sprintId?: string
  blockedReason?: string
  deferredReason?: string
  completedAt?: string
  createdAt: string
  updatedAt: string
}

export interface Sprint {
  id: string
  number: number
  goal: string
  startDate: string
  endDate: string
  committedStoryIds: string[]
  status: 'planned' | 'active' | 'completed'
  createdAt: string
  completedAt?: string
  /** Total story points of `done` stories recorded when sprint was completed. */
  velocity?: number
}

export interface DeferredItem {
  id: string
  originalType: 'story' | 'epic' | 'task'
  originalId: string
  reason: string
  deferredAt: string
  deferredFrom: string
  revisitBy?: string
}

export interface ChangelogEntry {
  timestamp: string
  type: 'added' | 'changed' | 'fixed' | 'removed' | 'deprecated' | 'deferred'
  description: string
  relatedItem?: string
  agent: string
}

export interface ProjectStatus {
  project: string
  lastUpdated: string
  currentSprintId: string | null
  epics: Epic[]
  stories: Story[]
  sprints: Sprint[]
  deferred: DeferredItem[]
  progress: {
    overall: number
    currentSprint: number
    byEpic: Record<string, number>
  }
}
