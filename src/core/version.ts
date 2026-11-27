import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * The installed aaid version, read from package.json so it can never drift from
 * the published release. Stamped into commit trailers, so a project's history
 * records which version produced each attribution.
 *
 * At runtime this file is dist/core/version.js, putting package.json two levels up.
 */
function readVersion(): string {
  try {
    const pkg = JSON.parse(
      readFileSync(join(__dirname, '../../package.json'), 'utf8')
    ) as { version?: string }
    return pkg.version ?? '0.0.0'
  } catch {
    return '0.0.0'
  }
}

export const AAID_VERSION: string = readVersion()
