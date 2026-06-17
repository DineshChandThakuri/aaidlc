export interface SkillDefinition {
  name: string
  command: string
  aliases: string[]
  description: string
  chatUsage: string
  systemPrompt: string
}

export interface SkillExecutionContext {
  skillName: string
  args: string[]
  projectName?: string
  stack?: string
  patterns?: string[]
}

export interface SkillResult {
  skill: string
  prompt: string
  output?: string
  mode: 'cli' | 'chat-prompt'
}
