import fs from 'fs-extra'
import path from 'path'

// ---------------------------------------------------------------------------
// `.aaid/memory.md` — persistent, agent-written project knowledge that survives
// across sessions. Complements `.aaid/state.json` (structured current state):
// state.json is *what is true now*, memory.md is *what we learned along the way*.
//
// Ownership: aaid seeds this file once and never overwrites it. The agent (and
// the developer) append to it. It is surfaced into every session via an
// `@.aaid/memory.md` import in CLAUDE.md.
// ---------------------------------------------------------------------------

export type MemoryType = 'decision' | 'gotcha' | 'pattern' | 'domain' | 'note'

const SECTION: Record<MemoryType, string> = {
  decision: '## Decisions',
  gotcha:   '## Gotchas & Bugs',
  pattern:  '## Patterns & Conventions',
  domain:   '## Domain',
  note:     '## Notes',
}

export const MEMORY_TYPES = Object.keys(SECTION) as MemoryType[]

function memoryPath(projectRoot: string): string {
  return path.join(projectRoot, '.aaid', 'memory.md')
}

function seedContent(): string {
  return `# Project Memory

<!-- Accumulated, agent-written project knowledge that persists across sessions. -->
<!-- aaid never overwrites this file — it only appends. Keep entries terse and dated. -->
<!-- Add via \`aaid remember "<note>" -t <type>\` or the /aaid-remember chat command. -->

## Decisions

_Architectural and product choices, and the reason behind each._

## Gotchas & Bugs

_Non-obvious failures and what to do instead._

## Patterns & Conventions

_Project-specific patterns worth following._

## Domain

_Domain language, business rules, and external-system quirks._

## Notes

_Anything else worth remembering next session._
`
}

/** Create `.aaid/memory.md` with the seed template if it does not already exist. */
export async function ensureMemoryFile(projectRoot: string): Promise<void> {
  const file = memoryPath(projectRoot)
  if (await fs.pathExists(file)) return
  await fs.ensureDir(path.dirname(file))
  await fs.writeFile(file, seedContent(), 'utf8')
}

/** Append a dated entry under the section for `type`. Creates the file/section if missing. */
export async function appendMemory(
  projectRoot: string,
  type: MemoryType,
  note: string
): Promise<string> {
  await ensureMemoryFile(projectRoot)
  const file    = memoryPath(projectRoot)
  const heading = SECTION[type]
  const date    = new Date().toISOString().slice(0, 10)
  const entry   = `- [${date}] ${note.trim()}`

  const lines = (await fs.readFile(file, 'utf8')).split('\n')
  const headingIdx = lines.findIndex(l => l.trim() === heading)

  if (headingIdx === -1) {
    // Section was removed/renamed — re-add it at the end with the entry.
    const tail = lines.length && lines[lines.length - 1] !== '' ? ['', ''] : ['']
    lines.push(...tail, heading, '', entry, '')
  } else {
    // Find the end of this section (next "## " heading, or EOF).
    let end = lines.length
    for (let i = headingIdx + 1; i < lines.length; i++) {
      if (lines[i].startsWith('## ')) { end = i; break }
    }
    // Trim trailing blank lines inside the section, then append the entry.
    let insertAt = end
    while (insertAt > headingIdx + 1 && lines[insertAt - 1].trim() === '') insertAt--
    lines.splice(insertAt, 0, entry)
  }

  await fs.writeFile(file, lines.join('\n'), 'utf8')
  return file
}

export async function readMemory(projectRoot: string): Promise<string | null> {
  const file = memoryPath(projectRoot)
  if (!(await fs.pathExists(file))) return null
  return fs.readFile(file, 'utf8')
}
