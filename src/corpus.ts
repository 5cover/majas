import { posix, win32 } from 'path'
import type { FSTree } from './fstree.js'

export type EntryKind = 'file' | 'directory' | 'other'

export interface CorpusEntry {
  name: string
  /** Kind of the object, after following a symbolic link. */
  kind: EntryKind
  symlink?: true
  /** A symbolic link whose target is missing or physically outside the root. Its kind is meaningless. */
  unsafe?: 'dangling' | 'escapes'
}

/**
 * Read access to the material below an edition root. Paths are normalized root-relative paths with `/` separators;
 * the root itself is `.`. Implementations must check physical containment of what they list and read.
 */
export interface Corpus {
  /** Lists the entries of a directory. Throws if it cannot be read. */
  list(path: string): readonly CorpusEntry[]
  /** Reads the bytes of a regular file. Throws if it cannot be read. */
  read(path: string): Uint8Array | string
  /** Whether Git ignores an untracked path. Absent when no repository filters the corpus. */
  ignored?(path: string, kind: 'file' | 'directory'): boolean
}

/** Returns why a path expression is not a portable relative reference, or `undefined`. */
export function checkExpression(expression: string): string | undefined {
  if (!expression) return 'a path cannot be empty'
  if (expression.includes('\\')) return 'paths use "/" as separator; backslashes are not allowed'
  if (expression.includes('\0')) return 'paths cannot contain NUL characters'
  if (win32.parse(expression).root) return 'paths must be relative'
  return undefined
}

/** Normalizes a path relative to a normalized base, or returns `undefined` when it escapes the root. */
export function joinPath(base: string, expression: string): string | undefined {
  const joined = posix.normalize(posix.join(base, expression)).replace(/\/+$/, '') || '.'
  return joined === '..' || joined.startsWith('../') ? undefined : joined
}

export function parentPath(path: string) {
  return posix.dirname(path)
}

/** Whether `path` lies strictly below `base`. */
export function isBelow(path: string, base: string) {
  return path !== base && (base === '.' ? path !== '.' : path.startsWith(base + '/'))
}

const strictUtf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

/** Decodes valid UTF-8 exactly, keeping a byte order mark, or returns `undefined`. */
export function decodeText(data: Uint8Array | string): string | undefined {
  if (typeof data === 'string') return data
  try {
    return strictUtf8.decode(data)
  } catch {
    return undefined
  }
}

export type Lookup = { entry: CorpusEntry } | { error: string }

/** Resolves paths against a corpus by exact spelling, caching directory listings for one operation. */
export class CorpusResolver {
  private readonly listings = new Map<string, readonly CorpusEntry[] | string>()
  constructor(readonly corpus: Corpus) {}

  /** Lists a directory, or returns why it cannot be read. */
  list(path: string): readonly CorpusEntry[] | string {
    let listing = this.listings.get(path)
    if (listing === undefined) {
      try {
        listing = this.corpus.list(path)
      } catch (error) {
        listing = `cannot read directory '${path}': ${error instanceof Error ? error.message : String(error)}`
      }
      this.listings.set(path, listing)
    }
    return listing
  }

  lookup(path: string): Lookup {
    if (path === '.') return { entry: { name: '.', kind: 'directory' } }
    const names = path.split('/')
    let directory = '.'
    for (let i = 0; i < names.length; i++) {
      const name = names[i]
      const listing = this.list(directory)
      if (typeof listing === 'string') return { error: listing }
      const entry = listing.find(e => e.name === name)
      const prefix = names.slice(0, i + 1).join('/')
      if (!entry) return { error: `'${prefix}' does not exist (names are matched exactly)` }
      if (entry.unsafe)
        return {
          error:
            entry.unsafe === 'dangling'
              ? `symbolic link '${prefix}' has no target`
              : `symbolic link '${prefix}' points outside the root`,
        }
      if (i < names.length - 1) {
        if (entry.kind !== 'directory') return { error: `'${prefix}' is not a directory` }
        directory = prefix
      } else {
        return { entry }
      }
    }
    throw new Error('unreachable')
  }
}

/** An in-memory corpus whose files are strings and directories maps, as produced by the filesystem formatter. */
export function treeCorpus(tree: FSTree): Corpus {
  const find = (path: string): FSTree => {
    let node = tree
    if (path === '.') return node
    for (const name of path.split('/')) {
      const next = typeof node === 'string' ? undefined : node.get(name)
      if (next === undefined) throw new Error(`no such file or directory: ${path}`)
      node = next
    }
    return node
  }
  return {
    list(path) {
      const node = find(path)
      if (typeof node === 'string') throw new Error(`not a directory: ${path}`)
      return Array.from(node, ([name, child]) => ({ name, kind: typeof child === 'string' ? 'file' : 'directory' }))
    },
    read(path) {
      const node = find(path)
      if (typeof node !== 'string') throw new Error(`not a file: ${path}`)
      return node
    },
  }
}
