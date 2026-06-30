import fs from 'fs-extra'
import path from 'path'

// ─── Types ────────────────────────────────────────────────────────────────────

export interface SymbolInfo {
  name: string
  kind: 'class' | 'function' | 'interface' | 'type' | 'const' | 'enum' | 'struct' | 'trait' | 'method'
}

export interface FileIndex {
  path: string           // relative to project root, forward slashes
  language: string
  mtime: number          // unix ms
  exports: SymbolInfo[]
  imports: string[]      // external import specifiers only
  localDeps: string[]    // resolved local dep paths (relative, forward slashes)
}

export interface CodeIndex {
  version: '1'
  builtAt: number
  fileCount: number
  files: Record<string, FileIndex>       // keyed by relative path
  reverseDeps: Record<string, string[]>  // file → files that import it
}

// ─── Language detection ───────────────────────────────────────────────────────

const EXT_TO_LANG: Record<string, string> = {
  '.ts': 'typescript', '.tsx': 'typescript',
  '.js': 'javascript', '.jsx': 'javascript', '.mjs': 'javascript', '.cjs': 'javascript',
  '.py': 'python',
  '.java': 'java',
  '.php': 'php',
  '.go': 'go',
  '.rb': 'ruby',
  '.rs': 'rust',
  '.cs': 'csharp',
}

// ─── Walk config ──────────────────────────────────────────────────────────────

const IGNORE_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', 'out', 'target', '.aaid',
  'coverage', '__pycache__', '.next', '.nuxt', 'vendor', 'bin', 'obj', 'pkg',
  '.turbo', 'generated', 'migrations', '.venv', 'venv', 'env',
])

const SKIP_PATTERNS = [
  /\.min\.[jt]sx?$/,
  /\.d\.ts$/,
  /\.generated\./,
  /\.(test|spec)\.[jt]sx?$/,
  /__tests__/,
]

const MAX_FILE_BYTES = 500_000

// ─── File walker ──────────────────────────────────────────────────────────────

async function walkSourceFiles(dir: string): Promise<string[]> {
  const results: string[] = []
  let entries: fs.Dirent[]
  try {
    entries = await fs.readdir(dir, { withFileTypes: true })
  } catch {
    return results
  }

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (!IGNORE_DIRS.has(entry.name) && !entry.name.startsWith('.')) {
        results.push(...(await walkSourceFiles(fullPath)))
      }
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase()
      if (!EXT_TO_LANG[ext]) continue
      if (SKIP_PATTERNS.some(p => p.test(entry.name))) continue
      try {
        const stat = await fs.stat(fullPath)
        if (stat.size > MAX_FILE_BYTES) continue
      } catch {
        continue
      }
      results.push(fullPath)
    }
  }
  return results
}

// ─── Symbol extractors ────────────────────────────────────────────────────────

function extractTypeScript(content: string): { exports: SymbolInfo[]; imports: string[] } {
  const exports: SymbolInfo[] = []
  const imports: string[] = []
  let m: RegExpExecArray | null

  // imports: import ... from '...'
  const importRe = /import\s+(?:type\s+)?(?:[\w*{},\s]+)\s+from\s+['"]([^'"]+)['"]/g
  while ((m = importRe.exec(content)) !== null) imports.push(m[1])

  // require(...)
  const requireRe = /require\s*\(\s*['"]([^'"]+)['"]\s*\)/g
  while ((m = requireRe.exec(content)) !== null) imports.push(m[1])

  // export class / function / interface / type / enum / const / abstract class
  const namedRe = /^export\s+(?:default\s+)?(?:abstract\s+)?(class|function|async\s+function|interface|type|enum|const|let)\s+(\w+)/gm
  while ((m = namedRe.exec(content)) !== null) {
    const rawKind = m[1].replace('async function', 'function').trim()
    const kind: SymbolInfo['kind'] = (['class', 'function', 'interface', 'type', 'enum', 'const'].includes(rawKind)
      ? rawKind : 'const') as SymbolInfo['kind']
    exports.push({ name: m[2], kind })
  }

  // export default class / function Name
  const defaultRe = /^export\s+default\s+(?:abstract\s+)?(class|function)\s+(\w+)/gm
  while ((m = defaultRe.exec(content)) !== null) {
    exports.push({ name: m[2], kind: m[1] as SymbolInfo['kind'] })
  }

  return { exports, imports }
}

function extractPython(content: string): { exports: SymbolInfo[]; imports: string[] } {
  const exports: SymbolInfo[] = []
  const imports: string[] = []
  let m: RegExpExecArray | null

  const classRe = /^class\s+(\w+)/gm
  while ((m = classRe.exec(content)) !== null) exports.push({ name: m[1], kind: 'class' })

  const funcRe = /^(?:async\s+)?def\s+(\w+)/gm
  while ((m = funcRe.exec(content)) !== null) {
    if (!m[1].startsWith('_')) exports.push({ name: m[1], kind: 'function' })
  }

  const importRe = /^import\s+([\w.]+)/gm
  while ((m = importRe.exec(content)) !== null) imports.push(m[1].split('.')[0])

  const fromRe = /^from\s+([\w.]+)\s+import/gm
  while ((m = fromRe.exec(content)) !== null) imports.push(m[1].split('.')[0])

  return { exports, imports }
}

function extractJava(content: string): { exports: SymbolInfo[]; imports: string[] } {
  const exports: SymbolInfo[] = []
  const imports: string[] = []
  let m: RegExpExecArray | null

  const classRe = /public\s+(?:abstract\s+|final\s+)?(class|interface|enum|record)\s+(\w+)/g
  while ((m = classRe.exec(content)) !== null) {
    const kind: SymbolInfo['kind'] = m[1] === 'interface' ? 'interface' : m[1] === 'enum' ? 'enum' : 'class'
    exports.push({ name: m[2], kind })
  }

  const methodRe = /public\s+(?:static\s+)?(?:final\s+)?(?:[\w<>[\]]+\s+)+(\w+)\s*\(/g
  while ((m = methodRe.exec(content)) !== null) {
    if (!['class', 'interface', 'enum', 'record'].includes(m[1]))
      exports.push({ name: m[1], kind: 'method' })
  }

  const importRe = /^import\s+([\w.]+);/gm
  while ((m = importRe.exec(content)) !== null) {
    const parts = m[1].split('.')
    if (parts.length > 1) imports.push(parts.slice(0, 2).join('.'))
  }

  return { exports, imports }
}

function extractPhp(content: string): { exports: SymbolInfo[]; imports: string[] } {
  const exports: SymbolInfo[] = []
  const imports: string[] = []
  let m: RegExpExecArray | null

  const classRe = /(?:abstract\s+|final\s+)?(class|interface|trait)\s+(\w+)/g
  while ((m = classRe.exec(content)) !== null)
    exports.push({ name: m[2], kind: m[1] as SymbolInfo['kind'] })

  const funcRe = /(?:public|protected|private)(?:\s+static)?\s+function\s+(\w+)/g
  while ((m = funcRe.exec(content)) !== null) exports.push({ name: m[1], kind: 'method' })

  const useRe = /^use\s+([\w\\]+)/gm
  while ((m = useRe.exec(content)) !== null) imports.push(m[1].split('\\').slice(-1)[0])

  return { exports, imports }
}

function extractGo(content: string): { exports: SymbolInfo[]; imports: string[] } {
  const exports: SymbolInfo[] = []
  const imports: string[] = []
  let m: RegExpExecArray | null

  // Exported functions (uppercase)
  const funcRe = /^func\s+(?:\(\w+\s+\*?\w+\)\s+)?([A-Z]\w*)\s*\(/gm
  while ((m = funcRe.exec(content)) !== null) exports.push({ name: m[1], kind: 'function' })

  // Exported types
  const typeRe = /^type\s+([A-Z]\w*)\s+(struct|interface)/gm
  while ((m = typeRe.exec(content)) !== null)
    exports.push({ name: m[1], kind: m[2] as SymbolInfo['kind'] })

  // import block
  const blockRe = /import\s*\(([^)]+)\)/gs
  while ((m = blockRe.exec(content)) !== null) {
    const pkgRe = /"([^"]+)"/g
    let pm: RegExpExecArray | null
    while ((pm = pkgRe.exec(m[1])) !== null) imports.push(pm[1])
  }
  const singleRe = /^import\s+"([^"]+)"/gm
  while ((m = singleRe.exec(content)) !== null) imports.push(m[1])

  return { exports, imports }
}

function extractRuby(content: string): { exports: SymbolInfo[]; imports: string[] } {
  const exports: SymbolInfo[] = []
  const imports: string[] = []
  let m: RegExpExecArray | null

  const classRe = /^(class|module)\s+(\w+)/gm
  while ((m = classRe.exec(content)) !== null) exports.push({ name: m[2], kind: 'class' })

  const defRe = /^\s*def\s+(?:self\.)?(\w+)/gm
  while ((m = defRe.exec(content)) !== null) {
    if (!m[1].startsWith('_')) exports.push({ name: m[1], kind: 'method' })
  }

  const requireRe = /require(?:_relative)?\s+['"]([^'"]+)['"]/g
  while ((m = requireRe.exec(content)) !== null) imports.push(m[1])

  return { exports, imports }
}

function extractRust(content: string): { exports: SymbolInfo[]; imports: string[] } {
  const exports: SymbolInfo[] = []
  const imports: string[] = []
  let m: RegExpExecArray | null

  const fnRe = /^pub\s+(?:async\s+)?fn\s+(\w+)/gm
  while ((m = fnRe.exec(content)) !== null) exports.push({ name: m[1], kind: 'function' })

  const typeRe = /^pub\s+(struct|trait|enum)\s+(\w+)/gm
  while ((m = typeRe.exec(content)) !== null)
    exports.push({ name: m[2], kind: m[1] as SymbolInfo['kind'] })

  const useRe = /^use\s+([\w:]+)/gm
  while ((m = useRe.exec(content)) !== null) imports.push(m[1].split('::')[0])

  return { exports, imports }
}

function extractCSharp(content: string): { exports: SymbolInfo[]; imports: string[] } {
  const exports: SymbolInfo[] = []
  const imports: string[] = []
  let m: RegExpExecArray | null

  const classRe = /(?:public|internal)\s+(?:abstract\s+|sealed\s+|static\s+|partial\s+)*(class|interface|struct|enum|record)\s+(\w+)/g
  while ((m = classRe.exec(content)) !== null) {
    const kind: SymbolInfo['kind'] = (['interface', 'enum', 'struct'].includes(m[1]) ? m[1] : 'class') as SymbolInfo['kind']
    exports.push({ name: m[2], kind })
  }

  const methodRe = /(?:public|internal|protected)\s+(?:static\s+|async\s+|override\s+|virtual\s+)*(?:[\w<>[\]?]+\s+)+(\w+)\s*\(/g
  while ((m = methodRe.exec(content)) !== null) {
    if (!['class', 'interface', 'struct', 'enum', 'record'].includes(m[1]))
      exports.push({ name: m[1], kind: 'method' })
  }

  const usingRe = /^using\s+([\w.]+);/gm
  while ((m = usingRe.exec(content)) !== null) imports.push(m[1].split('.')[0])

  return { exports, imports }
}

function extractSymbols(content: string, language: string): { exports: SymbolInfo[]; imports: string[] } {
  switch (language) {
    case 'typescript': case 'javascript': return extractTypeScript(content)
    case 'python':     return extractPython(content)
    case 'java':       return extractJava(content)
    case 'php':        return extractPhp(content)
    case 'go':         return extractGo(content)
    case 'ruby':       return extractRuby(content)
    case 'rust':       return extractRust(content)
    case 'csharp':     return extractCSharp(content)
    default:           return { exports: [], imports: [] }
  }
}

// ─── Local import resolver ────────────────────────────────────────────────────

const TRY_EXTENSIONS = [
  '.ts', '.tsx', '.js', '.jsx', '.py', '.java', '.php', '.go', '.rb', '.rs', '.cs',
  '/index.ts', '/index.tsx', '/index.js', '/__init__.py',
]

function resolveLocalImport(
  spec: string,
  fromAbsPath: string,
  projectRoot: string,
  fileSet: Set<string>,
): string | null {
  if (!spec.startsWith('.')) return null
  const fromDir = path.dirname(fromAbsPath)
  const resolved = path.resolve(fromDir, spec)
  const relBase = path.relative(projectRoot, resolved).replace(/\\/g, '/')

  if (fileSet.has(relBase)) return relBase
  for (const ext of TRY_EXTENSIONS) {
    const candidate = relBase + ext
    if (fileSet.has(candidate)) return candidate
  }
  return null
}

// ─── Core build ───────────────────────────────────────────────────────────────

async function processFile(
  absPath: string,
  relPath: string,
  projectRoot: string,
  fileSet: Set<string>,
): Promise<FileIndex | null> {
  const ext = path.extname(absPath).toLowerCase()
  const language = EXT_TO_LANG[ext] ?? 'unknown'

  let content: string
  let stat: fs.Stats
  try {
    [content, stat] = await Promise.all([fs.readFile(absPath, 'utf8'), fs.stat(absPath)])
  } catch {
    return null
  }

  const { exports, imports } = extractSymbols(content, language)

  const localDeps: string[] = []
  for (const imp of imports) {
    const resolved = resolveLocalImport(imp, absPath, projectRoot, fileSet)
    if (resolved && resolved !== relPath) localDeps.push(resolved)
  }

  return {
    path: relPath,
    language,
    mtime: stat.mtimeMs,
    exports,
    imports: [...new Set(imports.filter(i => !i.startsWith('.')))],
    localDeps: [...new Set(localDeps)],
  }
}

function buildReverseDeps(files: Record<string, FileIndex>): Record<string, string[]> {
  const rev: Record<string, string[]> = {}
  for (const [filePath, data] of Object.entries(files)) {
    for (const dep of data.localDeps) {
      if (!rev[dep]) rev[dep] = []
      if (!rev[dep].includes(filePath)) rev[dep].push(filePath)
    }
  }
  return rev
}

export async function buildIndex(
  projectRoot: string,
  onProgress?: (file: string, current: number, total: number) => void,
): Promise<CodeIndex> {
  const absFiles = await walkSourceFiles(projectRoot)
  const relFiles = absFiles.map(f => path.relative(projectRoot, f).replace(/\\/g, '/'))
  const fileSet = new Set(relFiles)
  const files: Record<string, FileIndex> = {}

  for (let i = 0; i < absFiles.length; i++) {
    onProgress?.(relFiles[i], i + 1, absFiles.length)
    const result = await processFile(absFiles[i], relFiles[i], projectRoot, fileSet)
    if (result) files[relFiles[i]] = result
  }

  return {
    version: '1',
    builtAt: Date.now(),
    fileCount: Object.keys(files).length,
    files,
    reverseDeps: buildReverseDeps(files),
  }
}

export async function incrementalUpdate(
  projectRoot: string,
  existing: CodeIndex,
  onProgress?: (file: string, current: number, total: number) => void,
): Promise<CodeIndex> {
  const absFiles = await walkSourceFiles(projectRoot)
  const relFiles = absFiles.map(f => path.relative(projectRoot, f).replace(/\\/g, '/'))
  const currentSet = new Set(relFiles)
  const fileSet = new Set(relFiles)

  const files: Record<string, FileIndex> = {}

  // Keep unchanged files from existing index
  for (const [relPath, data] of Object.entries(existing.files)) {
    if (currentSet.has(relPath)) files[relPath] = data
    // deleted files are simply not carried over
  }

  // Re-process new or modified files
  let processed = 0
  for (let i = 0; i < absFiles.length; i++) {
    const relPath = relFiles[i]
    let stat: fs.Stats
    try { stat = await fs.stat(absFiles[i]) } catch { continue }

    const cached = files[relPath]
    if (cached && cached.mtime >= stat.mtimeMs) continue

    processed++
    onProgress?.(relPath, processed, absFiles.length)
    const result = await processFile(absFiles[i], relPath, projectRoot, fileSet)
    if (result) files[relPath] = result
  }

  return {
    version: '1',
    builtAt: Date.now(),
    fileCount: Object.keys(files).length,
    files,
    reverseDeps: buildReverseDeps(files),
  }
}

// ─── Repomap generator ────────────────────────────────────────────────────────

export function generateRepomap(index: CodeIndex, projectName: string, language: string): string {
  const date = new Date(index.builtAt).toISOString().split('T')[0]
  const lines: string[] = [
    `# Codebase Map — ${projectName}`,
    `Built ${date} · ${index.fileCount} files · ${language}`,
    '',
    '> Navigation guide for agents. Read files in full before editing.',
    '',
  ]

  // Group by directory
  const byDir: Record<string, FileIndex[]> = {}
  for (const data of Object.values(index.files)) {
    const dir = path.dirname(data.path).replace(/\\/g, '/')
    if (!byDir[dir]) byDir[dir] = []
    byDir[dir].push(data)
  }

  for (const dir of Object.keys(byDir).sort()) {
    lines.push(`### ${dir === '.' ? '(root)' : dir + '/'}`)
    for (const data of byDir[dir].sort((a, b) => a.path.localeCompare(b.path))) {
      const filename = path.basename(data.path)
      const exportStr = data.exports.map(e => e.name).slice(0, 8).join(', ') || ''
      const localDepNames = data.localDeps.map(d => path.basename(d)).slice(0, 4).join(', ')
      const extImports = data.imports.slice(0, 3).join(', ')
      const depsStr = [localDepNames, extImports].filter(Boolean).join(', ')

      lines.push(filename)
      if (exportStr) lines.push(`  exports: ${exportStr}`)
      if (depsStr)   lines.push(`  deps: ${depsStr}`)
    }
    lines.push('')
  }

  return lines.join('\n')
}

// ─── Persistence ──────────────────────────────────────────────────────────────

const INDEX_PATH  = (root: string) => path.join(root, '.aaid', 'codeindex.json')
const REPOMAP_PATH = (root: string) => path.join(root, '.aaid', 'repomap.md')

export async function saveIndex(projectRoot: string, index: CodeIndex): Promise<void> {
  await fs.ensureDir(path.join(projectRoot, '.aaid'))
  await fs.writeJson(INDEX_PATH(projectRoot), index, { spaces: 2 })
}

export async function loadIndex(projectRoot: string): Promise<CodeIndex | null> {
  try {
    if (!(await fs.pathExists(INDEX_PATH(projectRoot)))) return null
    return await fs.readJson(INDEX_PATH(projectRoot))
  } catch {
    return null
  }
}

export async function saveRepomap(projectRoot: string, content: string): Promise<void> {
  await fs.ensureDir(path.join(projectRoot, '.aaid'))
  await fs.writeFile(REPOMAP_PATH(projectRoot), content, 'utf8')
}

export async function loadRepomap(projectRoot: string): Promise<string | null> {
  try {
    if (!(await fs.pathExists(REPOMAP_PATH(projectRoot)))) return null
    return await fs.readFile(REPOMAP_PATH(projectRoot), 'utf8')
  } catch {
    return null
  }
}

// ─── Staleness ────────────────────────────────────────────────────────────────

export interface StalenessResult {
  stale: boolean
  modifiedCount: number
  ageHours: number
}

export async function checkStaleness(projectRoot: string, index: CodeIndex): Promise<StalenessResult> {
  const ageHours = (Date.now() - index.builtAt) / 3_600_000
  let modifiedCount = 0

  for (const [relPath, data] of Object.entries(index.files)) {
    try {
      const stat = await fs.stat(path.join(projectRoot, relPath))
      if (stat.mtimeMs > data.mtime) modifiedCount++
    } catch {
      modifiedCount++ // deleted
    }
  }

  return { stale: ageHours > 24 || modifiedCount > 0, modifiedCount, ageHours }
}

// ─── Agent helper ─────────────────────────────────────────────────────────────

/**
 * Load repomap for injection into agent system prompts.
 * Returns null if no index exists (aaid index never run).
 * Inlines a staleness warning in the header when files have changed.
 */
export async function loadRepomapForAgent(projectRoot: string): Promise<string | null> {
  const [index, repomap] = await Promise.all([loadIndex(projectRoot), loadRepomap(projectRoot)])
  if (!index || !repomap) return null

  const { modifiedCount, ageHours } = await checkStaleness(projectRoot, index)
  if (modifiedCount > 0 || ageHours > 24) {
    const note = modifiedCount > 0
      ? `⚠ ${modifiedCount} file(s) changed since last index — run \`aaid index\` to refresh`
      : `⚠ Index is ${Math.round(ageHours)}h old — run \`aaid index\` to refresh`
    return repomap.replace(
      /^> Navigation guide.*$/m,
      `> ${note}. Read files in full before editing.`,
    )
  }

  return repomap
}
