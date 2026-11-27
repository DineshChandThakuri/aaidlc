import path from 'node:path'
import * as git from '../git.js'
import { isWorkspace, type AaidConfig } from '../../types/config.types.js'

/**
 * Which repositories a git-derived report should read.
 *
 * Reports project `git log`, so they are bounded by whatever repository the cwd
 * sits in. That is the whole answer in a single-repo project and in a monorepo,
 * where every service shares one history. It is not the answer in a **polyrepo
 * workspace**: `aaid.config.yaml` sits at a root with no `.git`, each service is
 * its own repository, and reading "the repository" there finds nothing at all.
 *
 * Resolution is deliberately non-interactive. Reports are advertised as
 * deterministic and CI-safe — that is why they need no API key — so a prompt at
 * the workspace root would turn `aaid report ai-usage` into something that hangs
 * or exits in a pipeline. The workspace root defaults to *every* service, the
 * same way `aaid context export` defaults to all apps in a non-TTY shell.
 */

export interface RepoSource {
  /** Service name, or null in a single-repo project where there is nothing to name. */
  name: string | null
  /** Absolute path to the repository root. */
  dir: string
}

export interface ResolveOptions {
  /** `--app <name>`: restrict to one configured service. */
  app?: string
  /** Directory the command was invoked from. */
  cwd: string
  /** Directory holding aaid.config.yaml, from `getConfigDir()`. */
  configDir: string | null
}

export class SourceError extends Error {}

/**
 * Path equality that survives Windows.
 *
 * `git rev-parse --show-toplevel` prints forward slashes; `repoRoot` runs the
 * result through `path.normalize`, which converts them to backslashes on Win32.
 * Comparing either form against a hand-normalised string silently never matches,
 * so both sides go through `path.resolve` and the comparison ignores case where
 * the filesystem does.
 */
function samePath(a: string, b: string): boolean {
  const x = path.resolve(a)
  const y = path.resolve(b)
  return process.platform === 'win32'
    ? x.toLowerCase() === y.toLowerCase()
    : x === y
}

/** Configured apps that are a git repository *in their own right*, in config order. */
function workspaceRepos(config: AaidConfig, configDir: string): RepoSource[] {
  const out: RepoSource[] = []
  for (const app of config.apps ?? []) {
    const dir = path.resolve(configDir, app.path)
    const root = git.repoRoot(dir)
    // An app whose repo root is somewhere above it is a monorepo subdirectory:
    // its history belongs to the shared repository, so including it here would
    // count the same commits once per service.
    if (root && samePath(root, dir)) {
      out.push({ name: app.name, dir })
    }
  }
  return out
}

export function resolveRepoSources(config: AaidConfig, opts: ResolveOptions): RepoSource[] {
  const { app, cwd, configDir } = opts
  const here = git.repoRoot(cwd)

  // ── --app <name> ─────────────────────────────────────────────────────────
  if (app) {
    if (!isWorkspace(config)) {
      throw new SourceError('--app requires workspace mode (workspace: true in aaid.config.yaml)')
    }
    const names = (config.apps ?? []).map(a => a.name)
    const match = (config.apps ?? []).find(a => a.name === app)
    if (!match) {
      throw new SourceError(`App "${app}" not found. Available apps: ${names.join(', ')}`)
    }

    const dir = path.resolve(configDir ?? cwd, match.path)
    const root = git.repoRoot(dir)
    if (!root) {
      throw new SourceError(
        `App "${app}" resolves to ${dir}, which is not inside a git repository — ` +
        `there is no commit history to report on.`
      )
    }
    // In a monorepo the app is a subdirectory of one shared repository, so the
    // history is the root's. Naming the source still lets --group-by service
    // label it, even though the commits are not separable by path here.
    return [{ name: match.name, dir: root }]
  }

  // ── Inside a service repository ──────────────────────────────────────────
  // Running from within a repo always means that repo, workspace or not. Anything
  // else would silently widen the scope of a command run in a specific place.
  if (here) {
    if (isWorkspace(config) && configDir) {
      const named = workspaceRepos(config, configDir).find(s => samePath(s.dir, here))
      if (named) return [named]
    }
    return [{ name: null, dir: here }]
  }

  // ── At a workspace root with no repository of its own ────────────────────
  if (isWorkspace(config) && configDir) {
    const repos = workspaceRepos(config, configDir)
    if (repos.length === 0) {
      throw new SourceError(
        `No git repositories found among the configured apps. Check the \`path\` of each entry ` +
        `under \`apps:\` in aaid.config.yaml.`
      )
    }
    return repos
  }

  throw new SourceError('Not a git repository — this report is derived from commit history.')
}

/** One-line description of what a report covered, for the document header. */
export function describeSources(sources: RepoSource[]): string {
  if (sources.length === 1) return sources[0].name ?? 'this repository'
  return `${sources.length} services — ${sources.map(s => s.name ?? '?').join(', ')}`
}
