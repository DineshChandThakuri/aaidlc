import fs from 'fs-extra'
import path from 'node:path'
import { findSecrets } from './secret-utils.js'
import type { StagedFile } from './git.js'

/**
 * Pre-commit safety scan over the staged set.
 *
 * `git add -A` is how credentials reach a repository: it sweeps in whatever is
 * sitting in the working tree. The consent step is the last point where a human
 * can see that before it becomes permanent history, so it is worth spending a
 * read of each staged file to flag the obvious cases.
 */

export interface ScanFinding {
  file: string
  kind: 'secret-content' | 'risky-filename' | 'large-file'
  detail: string
}

/** Filenames that should essentially never be committed. */
const RISKY_BASENAMES = new Set([
  '.env',
  '.env.local',
  '.env.production',
  '.env.development',
  'id_rsa',
  'id_dsa',
  'id_ecdsa',
  'id_ed25519',
  '.npmrc',
  '.pypirc',
  'credentials',
  'aws_credentials',
  '.htpasswd',
  'secrets.json',
  'serviceaccount.json',
])

const RISKY_EXTENSIONS = new Set(['.pem', '.pfx', '.p12', '.key', '.keystore', '.jks', '.ppk'])

/** Above this, a file is more likely an accident (build output, archive, dump). */
const LARGE_FILE_BYTES = 2 * 1024 * 1024

/** Only text files are worth reading for secret content. */
const SCANNABLE_EXTENSIONS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json', '.yaml', '.yml', '.toml', '.ini',
  '.env', '.sh', '.ps1', '.bat', '.py', '.rb', '.go', '.java', '.cs', '.php', '.rs',
  '.md', '.txt', '.xml', '.properties', '.conf', '.cfg', '.tf', '.tfvars', '.gradle',
])

const MAX_SCAN_BYTES = 512 * 1024

function isScannable(filePath: string): boolean {
  const ext = path.extname(filePath).toLowerCase()
  if (ext === '') return path.basename(filePath).startsWith('.') // dotfiles like .env
  return SCANNABLE_EXTENSIONS.has(ext)
}

/**
 * Scans staged files. Deleted entries are skipped — there is nothing on disk to
 * read, and removing a secret is the opposite of a problem.
 */
export async function scanStaged(
  files: StagedFile[],
  repoRoot: string
): Promise<ScanFinding[]> {
  const findings: ScanFinding[] = []

  for (const file of files) {
    if (file.status.startsWith('D')) continue

    const base = path.basename(file.path).toLowerCase()
    const ext = path.extname(file.path).toLowerCase()

    if (RISKY_BASENAMES.has(base) || RISKY_EXTENSIONS.has(ext)) {
      findings.push({
        file: file.path,
        kind: 'risky-filename',
        detail: 'credential-bearing filename — should normally be gitignored',
      })
      // Still fall through: a bad name AND a key inside is worth saying twice.
    }

    const abs = path.join(repoRoot, file.path)
    let stat: fs.Stats
    try {
      stat = await fs.stat(abs)
    } catch {
      continue // vanished between staging and scanning; git will complain, not us
    }

    if (stat.size > LARGE_FILE_BYTES) {
      findings.push({
        file: file.path,
        kind: 'large-file',
        detail: `${(stat.size / 1024 / 1024).toFixed(1)} MB — build output or data dump?`,
      })
      continue // do not read multi-megabyte files looking for keys
    }

    if (!isScannable(file.path) || stat.size > MAX_SCAN_BYTES) continue

    let content: string
    try {
      content = await fs.readFile(abs, 'utf8')
    } catch {
      continue
    }

    const secrets = findSecrets(content)
    if (secrets.length > 0) {
      findings.push({
        file: file.path,
        kind: 'secret-content',
        detail: `looks like a live credential: ${secrets.join(', ')}`,
      })
    }
  }

  return findings
}

/** Findings serious enough to warrant defaulting the consent prompt to "no". */
export function isBlocking(finding: ScanFinding): boolean {
  return finding.kind === 'secret-content' || finding.kind === 'risky-filename'
}
