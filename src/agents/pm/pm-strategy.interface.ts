import type { AIClient } from '../../core/ai-client.js'
import type { ArtifactManager } from '../../core/artifact-manager.js'
import type { AaidConfig } from '../../types/config.types.js'
import type { ContextEnvelope } from '../../types/agent.types.js'
import type { ArtifactKind } from '../../types/artifact.types.js'

export interface PmOutput {
  task: string
  content: string
  sections: Record<string, string>
}

export interface PmStrategy {
  readonly task: string
  readonly aliases: string[]
  readonly description: string
  readonly artifactKind?: ArtifactKind
  execute(
    envelope: ContextEnvelope,
    config: AaidConfig,
    aiClient: AIClient,
    artifactManager: ArtifactManager
  ): Promise<PmOutput>
}
