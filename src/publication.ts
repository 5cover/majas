import { Ajv } from 'ajv'
import pointer from 'json-pointer'
import type IRNode from './core/IRNode.js'
import { describeNode } from './core/IRNode.js'
import { DefaultMessages, type MessageOverrides } from './messages.js'

/** Provenance of a node backed by the corpus: a normalized path from the corpus root. */
export interface SourceRecord {
  kind: 'file' | 'directory'
  path: string
}

/** Interpretation of the node's `content` string. */
export interface ContentHints {
  format?: 'source' | 'text'
  language?: string
}

export interface Presentation {
  lineNumbers?: boolean
  highlighting?: boolean
  showPath?: boolean
  /** Summarize the files below a level with children. */
  statistics?: boolean
  /** Local to its node; never inherited. */
  pageBreakBefore?: boolean
}

export interface DocumentFacts {
  authors?: readonly string[]
  date?: string
  description?: string
  language?: string
  /** Translations of the text majas adds, as ICU MessageFormat strings. */
  messages?: MessageOverrides
}

export interface Navigation {
  toc?: boolean
  tocDepth?: number
  /** Add an index of the published files, arranged as their directory tree. */
  fileIndex?: boolean
}

/** Selection instructions of a filesystem inventory, recorded on its root so a composition can be emitted from it. */
export interface InventoryRecord {
  root: string
  include?: readonly string[]
  exclude?: readonly string[]
  git: 'auto' | 'off'
}

export interface PublicationMetadata {
  source?: SourceRecord
  content?: ContentHints
  presentation?: Presentation
  document?: DocumentFacts
  navigation?: Navigation
  inventory?: InventoryRecord
}

/** Inheritable presentation properties, in cascade order. */
export const InheritedPresentation = ['lineNumbers', 'highlighting', 'showPath', 'statistics'] as const

/** A normalized relative path: `.` or `/`-separated nonempty names other than `.` and `..`, without backslashes. */
export const NormalizedPathPattern = '^(?:\\.|(?!\\.\\.?(?:/|$))[^/\\\\]+(?:/(?!\\.\\.?(?:/|$))[^/\\\\]+)*)$'

const presentationSchema = {
  type: 'object',
  properties: {
    lineNumbers: { type: 'boolean' },
    highlighting: { type: 'boolean' },
    showPath: { type: 'boolean' },
    statistics: { type: 'boolean' },
    pageBreakBefore: { type: 'boolean' },
  },
} as const

const patterns = { type: 'array', items: { type: 'string' } } as const

export const PublicationMetadataSchema = {
  type: 'object',
  properties: {
    source: {
      type: 'object',
      required: ['kind', 'path'],
      properties: {
        kind: { enum: ['file', 'directory'] },
        path: { type: 'string', pattern: NormalizedPathPattern },
      },
    },
    content: {
      type: 'object',
      properties: {
        format: { enum: ['source', 'text'] },
        language: { type: 'string', minLength: 1 },
      },
    },
    presentation: presentationSchema,
    document: {
      type: 'object',
      properties: {
        authors: { type: 'array', items: { type: 'string' } },
        date: { type: 'string' },
        description: { type: 'string' },
        language: { type: 'string', minLength: 1 },
        messages: {
          type: 'object',
          additionalProperties: false,
          properties: Object.fromEntries(Object.keys(DefaultMessages).map(id => [id, { type: 'string' }])),
        },
      },
    },
    navigation: {
      type: 'object',
      properties: {
        toc: { type: 'boolean' },
        tocDepth: { type: 'integer', minimum: 1 },
        fileIndex: { type: 'boolean' },
      },
    },
    inventory: {
      type: 'object',
      required: ['root', 'git'],
      properties: {
        root: { type: 'string', minLength: 1 },
        include: patterns,
        exclude: patterns,
        git: { enum: ['auto', 'off'] },
      },
    },
  },
} as const

const validate = new Ajv({ allErrors: false }).compile(PublicationMetadataSchema)

/**
 * Validates the recognized publication namespaces of every node. Unknown namespaces and unknown properties of known
 * namespaces are ignored. Returns a description of the first violation, or `undefined`.
 */
export function findPublicationError(root: IRNode<object>): string | undefined {
  const pending: [IRNode<object>, number[]][] = [[root, []]]
  for (let entry = pending.pop(); entry; entry = pending.pop()) {
    const [node, indexes] = entry
    if (node.metadata !== undefined && !validate(node.metadata)) {
      const error = validate.errors![0]
      const property = pointer
        .parse(error.instancePath)
        .map(segment => (/^[A-Za-z_$][\w$]*$/.test(segment) ? `.${segment}` : `[${segment}]`))
        .join('')
      return `${describeNode(indexes, node)}: metadata${property} ${error.message ?? 'is invalid'}`
    }
    const items = node.children?.items ?? []
    for (let i = items.length - 1; i >= 0; i--) pending.push([items[i], [...indexes, i]])
  }
  return undefined
}

/**
 * Establishes that a document's recognized publication metadata is valid, for data from an external source such as
 * parsed IR JSON. Throws on the first violation.
 */
export function validatePublication<N extends IRNode<object>>(root: N): IRNode<PublicationMetadata> {
  const error = findPublicationError(root)
  if (error) throw new Error(`Invalid publication metadata: ${error}`)
  return root as IRNode<PublicationMetadata>
}
