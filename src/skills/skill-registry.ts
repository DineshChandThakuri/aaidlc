import type { SkillDefinition } from '../types/skill.types.js'
import { competitorAnalysisSkill } from './definitions/competitor-analysis.skill.js'
import { gtmStrategySkill } from './definitions/gtm-strategy.skill.js'
import { writeStorySkill } from './definitions/write-story.skill.js'
import { designArchitectureSkill } from './definitions/design-architecture.skill.js'
import { generateTestsSkill } from './definitions/generate-tests.skill.js'
import { reviewCodeSkill } from './definitions/review-code.skill.js'
import { threatModelSkill } from './definitions/threat-model.skill.js'
import { generateDocsSkill } from './definitions/generate-docs.skill.js'

export class SkillRegistry {
  private skills: Map<string, SkillDefinition> = new Map()

  register(skill: SkillDefinition): void {
    // Register by the primary command (strip leading slash, lowercase)
    const primaryKey = skill.command.toLowerCase()
    this.skills.set(primaryKey, skill)

    // Register by each alias
    for (const alias of skill.aliases) {
      const aliasKey = alias.toLowerCase()
      this.skills.set(aliasKey, skill)
    }
  }

  resolve(command: string): SkillDefinition | null {
    // Normalise: lowercase; add leading slash if missing
    let key = command.toLowerCase().trim()
    if (!key.startsWith('/')) {
      key = '/' + key
    }
    return this.skills.get(key) ?? null
  }

  list(): SkillDefinition[] {
    // Return unique skills only (deduped — one entry per skill regardless of aliases)
    const seen = new Set<string>()
    const unique: SkillDefinition[] = []
    for (const skill of this.skills.values()) {
      if (!seen.has(skill.command)) {
        seen.add(skill.command)
        unique.push(skill)
      }
    }
    return unique
  }
}

export function buildSkillRegistry(): SkillRegistry {
  const registry = new SkillRegistry()

  registry.register(competitorAnalysisSkill)
  registry.register(gtmStrategySkill)
  registry.register(writeStorySkill)
  registry.register(designArchitectureSkill)
  registry.register(generateTestsSkill)
  registry.register(reviewCodeSkill)
  registry.register(threatModelSkill)
  registry.register(generateDocsSkill)

  return registry
}
