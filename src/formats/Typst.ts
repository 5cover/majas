import DiagnosticError from '../core/DiagnosticError.js'
import type IRNode from '../core/IRNode.js'
import { findMetadataError } from '../core/IRNode.js'
import { findPublicationError, type PublicationMetadata } from '../publication.js'
import { template } from '../templates.js'
import { compareCodePoints } from '../util/string.js'
import prettyBytes from 'pretty-bytes'
import { findMessageError, Messages, type MessageId } from '../messages.js'

/** Messages without arguments, embedded formatted for templates. */
const staticMessages = ['fileIndex', 'emptyFile', 'untitled'] as const satisfies MessageId[]
import { posix } from 'path'

export const BuiltinPreambles = ['default', 'book'] as const

/** The Typst source of a built-in preamble. */
export function builtinPreamble(name: (typeof BuiltinPreambles)[number]): string {
  return template(`preambles/${name}.typ`)
}

/** One line of the file index: a directory or a file, in tree order, with the occurrences of a file. */
interface IndexEntry {
  name: string
  kind: 'file' | 'directory'
  depth: number
  occurrences?: number[]
}

/** Totals of a subtree as text in the document language; lines and size are absent when unknown. */
interface Statistics {
  files: string
  lines?: string
  size?: string
}

/** Values majas computes from the tree, so the Typst program only lays them out. */
interface Derived {
  /** The highlighting language: the explicit hint, or the source file extension. */
  language?: string
  occurrence?: number
  statistics?: Statistics
  fileIndex?: IndexEntry[]
}

interface View {
  title?: string
  content?: string
  metadata?: object
  derived?: Derived
  children?: { ordered: boolean; items: View[] }
}

interface Totals {
  files: number
  lines: number
  bytes: number
  complete: boolean
}

/** The number of lines of a text: one per line feed, plus an unterminated last line. */
function countLines(text: string) {
  return text === '' ? 0 : text.split('\n').length - (text.endsWith('\n') ? 1 : 0)
}

/**
 * The metadata embedded for templates: the node's metadata without what only majas uses: the inventory record, the
 * language hint already resolved into `derived.language`, and messages, embedded formatted. Metadata emptied by these removals is omitted.
 */
function embeddedMetadata(metadata: PublicationMetadata | undefined): object | undefined {
  if (metadata === undefined) return undefined
  const copy = { ...metadata }
  delete copy.inventory
  if (copy.document?.messages !== undefined) {
    const document = { ...copy.document }
    delete document.messages
    if (Object.keys(document).length) copy.document = document
    else delete copy.document
  }
  if (copy.content?.language !== undefined) {
    const content = { ...copy.content }
    delete content.language
    if (Object.keys(content).length) copy.content = content
    else delete copy.content
  }
  return Object.keys(copy).length || !Object.keys(metadata).length ? copy : undefined
}

/**
 * Builds the data view passed to preambles. Leaves have no children collection. File occurrences are
 * numbered in reading order when the root requests a file index, and levels requesting statistics receive the totals
 * of their subtree, counting every occurrence.
 */
function view(root: IRNode<PublicationMetadata>, locale: string, messages: Messages): View {
  const indexed = root.metadata?.navigation?.fileIndex === true
  const occurrences: { path: string; id: number }[] = []
  const walk = (node: IRNode<PublicationMetadata>): [View, Totals] => {
    const derived: Derived = {}
    const totals: Totals = { files: 0, lines: 0, bytes: 0, complete: true }
    const source = node.metadata?.source
    if (source?.kind === 'file') {
      totals.files = 1
      if (node.content === undefined) totals.complete = false
      else {
        totals.lines = countLines(node.content)
        totals.bytes = Buffer.byteLength(node.content, 'utf8')
      }
      if (indexed) {
        derived.occurrence = occurrences.length
        occurrences.push({ path: source.path, id: derived.occurrence })
      }
    }
    // The extension is only a guess at the language; an explicit hint wins.
    const extension = source?.kind === 'file' ? posix.extname(source.path).slice(1) : ''
    const language = node.metadata?.content?.language ?? (extension || undefined)
    if (language !== undefined) derived.language = language
    const items = node.children?.items ?? []
    const children = items.map(child => {
      const [childView, childTotals] = walk(child)
      totals.files += childTotals.files
      totals.lines += childTotals.lines
      totals.bytes += childTotals.bytes
      totals.complete &&= childTotals.complete
      return childView
    })
    if (node !== root && items.length && node.metadata?.presentation?.statistics === true)
      derived.statistics = {
        files: messages.format('files', totals.files),
        ...(totals.complete && {
          lines: messages.format('lines', totals.lines),
          size: prettyBytes(totals.bytes, { binary: true, locale }),
        }),
      }
    if (node === root && indexed) derived.fileIndex = fileIndex(occurrences)
    const metadata = embeddedMetadata(node.metadata)
    return [
      {
        ...(node.title !== undefined && { title: node.title }),
        ...(node.content !== undefined && { content: node.content }),
        ...(metadata !== undefined && { metadata }),
        ...(Object.keys(derived).length && { derived }),
        ...(items.length && { children: { ordered: node.children!.ordered, items: children } }),
      },
      totals,
    ]
  }
  return walk(root)[0]
}

interface IndexDirectory {
  directories: Map<string, IndexDirectory>
  files: Map<string, number[]>
}

/**
 * Arranges file occurrences as the directory tree of their source paths, with intermediate directories and siblings
 * in code point order. A file occurring several times is one entry listing every occurrence.
 */
function fileIndex(occurrences: readonly { path: string; id: number }[]): IndexEntry[] {
  const top: IndexDirectory = { directories: new Map(), files: new Map() }
  for (const { path, id } of occurrences) {
    const names = path.split('/')
    let directory = top
    for (const name of names.slice(0, -1)) {
      let next = directory.directories.get(name)
      if (!next) directory.directories.set(name, (next = { directories: new Map(), files: new Map() }))
      directory = next
    }
    const file = names[names.length - 1]
    directory.files.set(file, [...(directory.files.get(file) ?? []), id])
  }
  const entries: IndexEntry[] = []
  const flatten = (directory: IndexDirectory, depth: number) => {
    const names = [...new Set([...directory.directories.keys(), ...directory.files.keys()])].sort(compareCodePoints)
    for (const name of names) {
      const sub = directory.directories.get(name)
      if (sub) {
        entries.push({ name, kind: 'directory', depth })
        flatten(sub, depth + 1)
      }
      const ids = directory.files.get(name)
      if (ids) entries.push({ name, kind: 'file', depth, occurrences: ids })
    }
  }
  flatten(top, 0)
  return entries
}

/**
 * Emits a standalone Typst program: public helpers, the preamble, the shared traversal, and the document embedded as
 * JSON data in a string literal. Text never becomes Typst syntax. The program needs no file, package or network.
 */
export function emitTypst(root: IRNode<object>, preamble: string): string {
  const invalid = findMetadataError(root) ?? findPublicationError(root)
  if (invalid) throw new DiagnosticError([`cannot emit Typst: ${invalid}`])
  const publication = root as IRNode<PublicationMetadata>
  const locale = documentLocale(publication)
  const localeName = locale?.baseName ?? 'en'
  const overrides = publication.metadata?.document?.messages ?? {}
  for (const [id, message] of Object.entries(overrides)) {
    const error = findMessageError(id as MessageId, message, localeName)
    if (error) throw new DiagnosticError([`cannot emit Typst: message '${id}' cannot be formatted: ${error}`])
  }
  const messages = new Messages(localeName, overrides)
  const data = (value: unknown) =>
    `json(bytes(${typstString(
      JSON.stringify(value, (key, value: unknown) => {
        if (/\p{Surrogate}/u.test(key) || (typeof value === 'string' && /\p{Surrogate}/u.test(value)))
          throw new DiagnosticError([
            'cannot emit Typst: the document contains a lone surrogate, which is not valid text',
          ])
        return value
      })
    )}))`
  const document = data(view(publication, localeName, messages))
  return [
    '// Generated by majas. A standalone Typst program, written for Typst 0.15.',
    '',
    '// ---- majas data ----',
    '// `text` arguments for the document language.',
    `#let majas-text-language = ${textLanguage(locale)}`,
    '// Text majas adds to the publication, in the document language.',
    `#let majas-messages = ${data(Object.fromEntries(staticMessages.map(id => [id, messages.format(id)])))}`,
    '',
    '// ---- majas helpers ----',
    template('prelude.typ'),
    '// ---- preamble ----',
    preamble.endsWith('\n') ? preamble : preamble + '\n',
    '// ---- majas traversal ----',
    template('traversal.typ'),
    '// ---- document ----',
    `#let _majas-document = ${document}`,
    '#_majas-publish(_majas-document)',
    '',
  ].join('\n')
}

/** A Typst string literal for text without control characters, such as JSON text. */
function typstString(text: string) {
  return `"${text.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`
}

/** The root's language tag parsed by Intl.Locale, or `undefined` without one. */
function documentLocale(root: IRNode<PublicationMetadata>): Intl.Locale | undefined {
  const tag = root.metadata?.document?.language
  if (tag === undefined) return undefined
  try {
    return new Intl.Locale(tag)
  } catch {
    throw new DiagnosticError([`cannot emit Typst: document.language '${tag}' is not a valid language tag`])
  }
}

/**
 * Typst `text` arguments for the document locale. Typst accepts only two- or three-letter languages and two-letter
 * regions; other subtags stay in the metadata only.
 */
function textLanguage(locale: Intl.Locale | undefined) {
  if (locale === undefined) return '(:)'
  const parts = [
    ...(/^[a-z]{2,3}$/.test(locale.language) ? [`lang: ${typstString(locale.language)}`] : []),
    ...(locale.region !== undefined && /^[A-Z]{2}$/.test(locale.region)
      ? [`region: ${typstString(locale.region)}`]
      : []),
  ]
  return parts.length ? `(${parts.join(', ')},)` : '(:)'
}
