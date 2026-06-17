import type { PmStrategy } from './pm-strategy.interface.js'

/**
 * Builds a lookup map from every strategy's task name and aliases to the strategy
 * instance. Keys are lower-cased so lookups are case-insensitive by convention.
 *
 * @param strategies - Array of all registered PmStrategy instances.
 * @returns A Map where each key is a task name or alias and the value is the
 *          corresponding strategy.
 * @throws {Error} If two strategies share the same task name or alias (collision
 *         detected at registration time to surface configuration errors early).
 */
export function buildPmRegistry(strategies: PmStrategy[]): Map<string, PmStrategy> {
  const registry = new Map<string, PmStrategy>()

  for (const strategy of strategies) {
    const keys = [strategy.task, ...strategy.aliases]
    for (const key of keys) {
      const normalised = key.toLowerCase()
      if (registry.has(normalised)) {
        const existing = registry.get(normalised)!
        throw new Error(
          `PM registry collision: key "${normalised}" is claimed by both ` +
          `"${existing.task}" and "${strategy.task}".`
        )
      }
      registry.set(normalised, strategy)
    }
  }

  return registry
}
