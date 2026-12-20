import fs from 'fs'
import { dirname, isAbsolute, join, relative, sep } from 'path'
import { findUpSync } from 'find-up'
import isPathInside from 'is-path-inside'
import { CheckRepoActions, simpleGit, type SimpleGit } from 'simple-git'
import DiagnosticError from './core/DiagnosticError.js'
import type { Corpus, CorpusEntry } from './corpus.js'

export interface DiskCorpus extends Corpus {
  /** Whether a file created at this root-relative path would be ignored by Git. */
  ignoresNew(path: string): Promise<boolean>
}

const gitOptOut = 'disable Git filtering with --in-no-git, or `git: off` in a composition'

/**
 * Opens a directory of the working tree as a corpus. Listings and reads go through the resolved physical path, which
 * must stay inside the resolved root. With `git: auto`, a repository governing the root filters ignored untracked
 * paths using Git itself.
 */
export async function openDiskCorpus(root: string, git: 'auto' | 'off'): Promise<DiskCorpus> {
  let realRoot: string
  try {
    realRoot = fs.realpathSync.native(root)
    if (!fs.statSync(realRoot).isDirectory()) throw new Error('not a directory')
  } catch (error) {
    throw new DiagnosticError([`root '${root}' is not an existing directory: ${message(error)}`])
  }
  const inside = (path: string) => path === realRoot || isPathInside(path, realRoot)
  const physical = (path: string) => {
    const real = fs.realpathSync.native(path === '.' ? root : join(root, ...path.split('/')))
    if (!inside(real)) throw new Error(`'${path}' resolves outside the root`)
    return real
  }
  const filter = git === 'auto' ? await gitFilter(root) : undefined
  return {
    list(path) {
      const real = physical(path)
      return fs.readdirSync(real, { withFileTypes: true }).map((dirent): CorpusEntry => {
        if (!dirent.isSymbolicLink())
          return { name: dirent.name, kind: dirent.isDirectory() ? 'directory' : dirent.isFile() ? 'file' : 'other' }
        let target: string
        try {
          target = fs.realpathSync.native(join(real, dirent.name))
        } catch {
          return { name: dirent.name, kind: 'other', symlink: true, unsafe: 'dangling' }
        }
        if (!inside(target)) return { name: dirent.name, kind: 'other', symlink: true, unsafe: 'escapes' }
        const stat = fs.statSync(target)
        return {
          name: dirent.name,
          kind: stat.isDirectory() ? 'directory' : stat.isFile() ? 'file' : 'other',
          symlink: true,
        }
      })
    },
    read: path => fs.readFileSync(physical(path)),
    ...(filter && {
      ignored: (path, kind) => !(kind === 'file' ? filter.files : filter.directories).has(path),
    }),
    ignoresNew: async path => (filter ? (await filter.git.checkIgnore([path])).length > 0 : false),
  }
}

async function gitFilter(root: string) {
  const git = simpleGit({ baseDir: root })
  const inWorkTree = await git.checkIsRepo(CheckRepoActions.IN_TREE).catch((error: unknown) => error)
  if (inWorkTree !== true) {
    // A repository is detected by a `.git` entry above the root; one that Git cannot evaluate must not be ignored.
    const detected = findUpSync('.git', { cwd: root, type: 'both' })
    if (detected === undefined) return undefined
    throw new DiagnosticError([
      `cannot evaluate the Git repository at '${dirname(detected)}': ${inWorkTree === false ? 'the root is not inside its working tree' : message(inWorkTree).trim()}`,
      `  Install or repair Git, or ${gitOptOut}.`,
    ])
  }
  const listed = (await git.raw(['ls-files', '-z', '--cached', '--others', '--exclude-standard']))
    .split('\0')
    .filter(Boolean)
  const files = new Set(listed)
  const directories = new Set<string>()
  for (const file of listed)
    for (let i = file.indexOf('/'); i !== -1; i = file.indexOf('/', i + 1)) directories.add(file.slice(0, i))
  return { git: git as SimpleGit, files, directories }
}

/** The root as a `/`-separated path relative to the working directory, or `undefined` if none exists. */
export function portableRoot(root: string): string | undefined {
  const rel = relative(process.cwd(), root)
  return isAbsolute(rel) ? undefined : rel.split(sep).join('/') || '.'
}

function message(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}
