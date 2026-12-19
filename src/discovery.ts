import DiagnosticError from './core/DiagnosticError.js'
import type IRNode from './core/IRNode.js'
import { CorpusResolver, decodeText, type Corpus } from './corpus.js'
import { compileSelection, type Selection } from './glob.js'
import type { InventoryRecord, PublicationMetadata } from './publication.js'
import { compareCodePoints } from './util/string.js'

export interface DiscoveredDirectory {
  kind: 'directory'
  name: string
  path: string
  children: DiscoveredNode[]
}

export type DiscoveredNode = { kind: 'file'; name: string; path: string } | DiscoveredDirectory

export interface Discovery {
  /** Directories without eligible descendants are omitted. Siblings are in code point order. */
  tree: DiscoveredDirectory
  /** Eligible file paths in pre-order. */
  files: string[]
}

/**
 * Discovers the eligible regular files of a corpus: Git administrative entries, ignored untracked paths and
 * unselected files are omitted, directory links are not followed, and no file is opened.
 */
export function discover(resolver: CorpusResolver, selection: Selection): Discovery {
  const selected = compileSelection(selection)
  if (Array.isArray(selected)) throw new DiagnosticError(selected)
  const errors: string[] = []
  const files: string[] = []
  const { ignored } = resolver.corpus
  const walk = (path: string, name: string): DiscoveredDirectory => {
    const directory: DiscoveredDirectory = { kind: 'directory', name, path, children: [] }
    const listing = resolver.list(path)
    if (typeof listing === 'string') {
      errors.push(listing)
      return directory
    }
    for (const entry of [...listing].sort((a, b) => compareCodePoints(a.name, b.name))) {
      if (entry.name === '.git') continue
      const child = path === '.' ? entry.name : `${path}/${entry.name}`
      const kind = entry.kind === 'directory' && !entry.unsafe ? 'directory' : 'file'
      if (ignored?.call(resolver.corpus, child, kind)) continue
      if (entry.unsafe) {
        if (selected(child))
          errors.push(
            `eligible symbolic link '${child}' ${entry.unsafe === 'dangling' ? 'has no target' : 'points outside the root'}; exclude it or fix the link`
          )
      } else if (entry.kind === 'directory') {
        if (entry.symlink) continue
        const sub = walk(child, entry.name)
        if (sub.children.length) directory.children.push(sub)
      } else if (entry.kind === 'file' && selected(child)) {
        directory.children.push({ kind: 'file', name: entry.name, path: child })
        files.push(child)
      }
    }
    return directory
  }
  const tree = walk('.', '.')
  if (errors.length) throw new DiagnosticError(errors)
  return { tree, files }
}

export interface InventoryOptions extends Selection {
  mode: 'tree' | 'literal'
  /** Portable root recorded for composition output; omit when the root cannot be expressed portably. */
  root?: string
  git: 'auto' | 'off'
}

/** Builds an ordered IR inventory of a corpus. Literal mode adds the exact text of each file. */
export function inventory(corpus: Corpus, options: InventoryOptions): IRNode<PublicationMetadata> {
  const { tree } = discover(new CorpusResolver(corpus), options)
  const errors: string[] = []
  const convert = (node: DiscoveredNode): IRNode<PublicationMetadata> => {
    const source = { kind: node.kind, path: node.path }
    if (node.kind === 'directory')
      return { title: node.name, metadata: { source }, children: { ordered: true, items: node.children.map(convert) } }
    if (options.mode === 'tree') return { title: node.name, metadata: { source } }
    let content: string | undefined
    try {
      content = decodeText(corpus.read(node.path))
      if (content === undefined)
        errors.push(`file '${node.path}' is not valid UTF-8 text; exclude it with a discovery pattern`)
    } catch (error) {
      errors.push(`cannot read file '${node.path}': ${error instanceof Error ? error.message : String(error)}`)
    }
    return { title: node.name, content, metadata: { source } }
  }
  const items = tree.children.map(convert)
  if (errors.length) throw new DiagnosticError(errors)
  const record: InventoryRecord | undefined =
    options.root === undefined
      ? undefined
      : {
          root: options.root,
          ...(options.include && { include: [...options.include] }),
          ...(options.exclude && { exclude: [...options.exclude] }),
          git: options.git,
        }
  return { ...(record && { metadata: { inventory: record } }), children: { ordered: true, items } }
}
