import type { StateCoordinator } from './state-coordinator.js'
import type {
  ProjectStatus, Epic, Story, Sprint, DeferredItem, ItemStatus,
} from '../types/artifact.types.js'

export class TrackingManager {
  constructor(private coordinator: StateCoordinator) {}

  async load(): Promise<ProjectStatus> {
    const state = await this.coordinator.load()
    return state.tracking
  }

  async addEpic(epic: Epic): Promise<void> {
    await this.coordinator.mutate(s => {
      s.tracking.epics.push(epic)
      s.tracking.lastUpdated = new Date().toISOString()
    })
  }

  async updateEpicStatus(epicId: string, status: ItemStatus): Promise<void> {
    await this.coordinator.mutate(s => {
      const epic = s.tracking.epics.find(e => e.id === epicId)
      if (epic) {
        epic.status    = status
        epic.updatedAt = new Date().toISOString()
      }
      s.tracking.lastUpdated = new Date().toISOString()
    })
  }

  async addStory(story: Story): Promise<void> {
    await this.coordinator.mutate(s => {
      s.tracking.stories.push(story)
      const epic = s.tracking.epics.find(e => e.id === story.epicId)
      if (epic && !epic.storyIds.includes(story.id)) epic.storyIds.push(story.id)
      s.tracking.progress    = computeProgress(s.tracking)
      s.tracking.lastUpdated = new Date().toISOString()
    })
  }

  async updateStoryStatus(
    storyId: string,
    status: ItemStatus,
    meta?: { blockedReason?: string; deferredReason?: string }
  ): Promise<void> {
    await this.coordinator.mutate(s => {
      const story = s.tracking.stories.find(x => x.id === storyId)
      if (!story) return
      story.status    = status
      story.updatedAt = new Date().toISOString()
      if (status === 'done')     story.completedAt    = new Date().toISOString()
      if (meta?.blockedReason)   story.blockedReason  = meta.blockedReason
      if (meta?.deferredReason)  story.deferredReason = meta.deferredReason
      if (status === 'deferred' && meta?.deferredReason) {
        const deferred: DeferredItem = {
          id:           `DEF-${String(s.tracking.deferred.length + 1).padStart(3, '0')}`,
          originalType: 'story',
          originalId:   storyId,
          reason:       meta.deferredReason,
          deferredAt:   new Date().toISOString(),
          deferredFrom: s.tracking.currentSprintId ?? 'unknown',
        }
        s.tracking.deferred.push(deferred)
      }
      s.tracking.progress    = computeProgress(s.tracking)
      s.tracking.lastUpdated = new Date().toISOString()
    })
  }

  async createSprint(sprint: Sprint): Promise<void> {
    await this.coordinator.mutate(s => {
      s.tracking.sprints.push(sprint)
      s.tracking.lastUpdated = new Date().toISOString()
    })
  }

  async activateSprint(sprintId: string): Promise<void> {
    await this.coordinator.mutate(s => {
      const sprint = s.tracking.sprints.find(sp => sp.id === sprintId)
      if (sprint) sprint.status = 'active'
      s.tracking.currentSprintId = sprintId
      s.tracking.lastUpdated     = new Date().toISOString()
    })
  }

  async completeSprint(sprintId: string, velocity?: number): Promise<void> {
    await this.coordinator.mutate(s => {
      const sprint = s.tracking.sprints.find(sp => sp.id === sprintId)
      if (sprint) {
        sprint.status      = 'completed'
        sprint.completedAt = new Date().toISOString()
        if (velocity !== undefined) sprint.velocity = velocity
      }
      if (s.tracking.currentSprintId === sprintId) s.tracking.currentSprintId = null
      s.tracking.lastUpdated = new Date().toISOString()
    })
  }

  async getStory(id: string): Promise<Story | null> {
    const state = await this.coordinator.load()
    return state.tracking.stories.find(s => s.id === id) ?? null
  }

  async storiesByStatus(status: ItemStatus): Promise<Story[]> {
    const state = await this.coordinator.load()
    return state.tracking.stories.filter(s => s.status === status)
  }

  async currentSprintStories(): Promise<Story[]> {
    const state = await this.coordinator.load()
    if (!state.tracking.currentSprintId) return []
    const sprint = state.tracking.sprints.find(s => s.id === state.tracking.currentSprintId)
    if (!sprint) return []
    return state.tracking.stories.filter(s => sprint.committedStoryIds.includes(s.id))
  }
}

export function computeProgress(status: ProjectStatus): ProjectStatus['progress'] {
  const total  = status.stories.length
  const done   = status.stories.filter(s => s.status === 'done').length
  const overall = total === 0 ? 0 : Math.round((done / total) * 100)

  let currentSprint = 0
  if (status.currentSprintId) {
    const sprint    = status.sprints.find(s => s.id === status.currentSprintId)
    const committed = sprint?.committedStoryIds.length ?? 0
    const spDone    = status.stories.filter(
      s => sprint?.committedStoryIds.includes(s.id) && s.status === 'done'
    ).length
    currentSprint = committed === 0 ? 0 : Math.round((spDone / committed) * 100)
  }

  const byEpic: Record<string, number> = {}
  for (const epic of status.epics) {
    const epicStories = status.stories.filter(s => s.epicId === epic.id)
    const epicDone    = epicStories.filter(s => s.status === 'done').length
    byEpic[epic.id]   = epicStories.length === 0 ? 0 : Math.round((epicDone / epicStories.length) * 100)
  }

  return { overall, currentSprint, byEpic }
}
