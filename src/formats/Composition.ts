import { Ajv } from 'ajv'
import pointer from 'json-pointer'
import { posix } from 'path'
import {
  Document as YamlDocument,
  isMap,
  isNode,
  isScalar,
  LineCounter,
  Pair,
  parseDocument,
  Scalar,
  visit,
  YAMLMap,
  type Node as YamlNode,
} from 'yaml'
import schema from '../../schemas/composition.schema.json' with { type: 'json' }
import DiagnosticError from '../core/DiagnosticError.js'
import type IRNode from '../core/IRNode.js'
import { describeNode } from '../core/IRNode.js'
import { checkExpression, CorpusResolver, decodeText, isBelow, joinPath, parentPath, type Corpus } from '../corpus.js'
import { discover } from '../discovery.js'
import { findMessageError, type MessageId, type MessageOverrides } from '../messages.js'
import {
  findPublicationError,
  InheritedPresentation,
  type ContentHints,
  type DocumentFacts,
  type Navigation,
  type Presentation,
  type PublicationMetadata,
} from '../publication.js'

type Hierarchy = 'strict' | 'descendants' | 'unrestricted'

/** The control fields of a composition, after schema validation. Levels are read from the YAML tree to keep order. */
interface CompositionData {
  root?: string
  title?: string
  authors?: string[]
  date?: string
  description?: string
  language?: string
  messages?: MessageOverrides
  style?: { duplicates?: boolean; exhaustive?: boolean; hierarchy?: Hierarchy }
  include?: string[]
  exclude?: string[]
  git?: 'auto' | 'off'
  presentation?: Presentation
  navigation?: Navigation
}

interface LevelMetadata {
  path?: string | null
  title?: string
  presentation?: Presentation
  content?: ContentHints
}

/** Settings that select the corpus a composition resolves against. */
export interface CompositionSettings {
  /** Relative directory, resolved against the working directory of the invocation. */
  root: string
  git: 'auto' | 'off'
  include?: readonly string[]
  exclude?: readonly string[]
}

export interface LoadedComposition {
  readonly name: string
  readonly settings: CompositionSettings
  readonly data: CompositionData
  readonly document: YamlDocument.Parsed
  readonly lineCounter: LineCounter
}

const validateSchema = new Ajv({ allErrors: true, allowUnionTypes: true }).compile<CompositionData>(schema)

/**
 * Parses a composition as a single YAML 1.2 document with the Core schema, rejecting duplicate keys, non-string keys,
 * anchors, aliases and tags, then validates its fields against the composition schema.
 */
export function loadComposition(text: string, name = '<composition>'): LoadedComposition {
  const lineCounter = new LineCounter()
  const document = parseDocument(text, {
    version: '1.2',
    schema: 'core',
    merge: false,
    uniqueKeys: false,
    lineCounter,
    prettyErrors: false,
  })
  const at = (offset: number | undefined) => {
    if (offset === undefined) return name
    const { line, col } = lineCounter.linePos(offset)
    return `${name}:${line}:${col}`
  }
  const diagnostics = document.errors.map(error => `${at(error.pos[0])}: ${error.message.split('\n')[0]}`)
  const checkProperties = (node: YamlNode) => {
    if (node.anchor) diagnostics.push(`${at(node.range?.[0])}: anchors are not supported`)
    if (node.tag) diagnostics.push(`${at(node.range?.[0])}: tags are not supported (${node.tag})`)
  }
  visit(document, {
    Alias(_, node) {
      diagnostics.push(`${at(node.range?.[0])}: aliases are not supported; repeat the value explicitly`)
    },
    Node: (_, node) => checkProperties(node),
    // A Map visitor replaces the Node visitor for mappings.
    Map(_, map) {
      checkProperties(map)
      const seen = new Map<unknown, YamlNode>()
      for (const { key } of map.items as Pair<YamlNode>[]) {
        if (!isScalar(key)) continue
        const first = seen.get(key.value)
        if (first)
          diagnostics.push(
            `${at(key.range?.[0])}: key '${String(key.value)}' repeats the key at ${at(first.range?.[0])}; sibling keys must be unique`
          )
        else seen.set(key.value, key)
      }
    },
    Pair(_, pair) {
      const key = pair.key as YamlNode | null
      if (!isScalar(key) || typeof key.value !== 'string')
        diagnostics.push(
          `${at(key?.range?.[0])}: keys must be strings; quote ${isScalar(key) ? `'${String(key.value)}'` : 'this key'} to use it as a name`
        )
    },
  })
  if (diagnostics.length) throw new DiagnosticError(diagnostics)
  if (!isMap(document.contents))
    throw new DiagnosticError([`${name}: a composition is a mapping with a 'contents' field`])
  const data: unknown = document.toJS()
  if (!validateSchema(data)) {
    throw new DiagnosticError(
      validateSchema.errors!.map(error => {
        const segments = pointer.parse(error.instancePath)
        const extra = (error.params as { additionalProperty?: string }).additionalProperty
        const node =
          extra === undefined
            ? (document.getIn(segments, true) as YamlNode | undefined)
            : ((document.getIn(segments, true) as YAMLMap<YamlNode>).items.find(
                p => isScalar(p.key) && p.key.value === extra
              )?.key ?? undefined)
        const field = [...segments, ...(extra === undefined ? [] : [extra])].map(s => (s === '' ? "''" : s)).join('.')
        const message = extra === undefined ? error.message : 'is not a recognized field'
        return `${at(node?.range?.[0])}: ${field || 'composition'} ${message ?? 'is invalid'}`
      })
    )
  }
  const root = data.root ?? '.'
  const rootError = checkExpression(root)
  if (rootError)
    throw new DiagnosticError([`${at((document.get('root', true) as YamlNode).range?.[0])}: root ${rootError}`])
  if (data.language !== undefined) {
    try {
      new Intl.Locale(data.language)
    } catch {
      throw new DiagnosticError([
        `${at((document.get('language', true) as YamlNode).range?.[0])}: language '${data.language}' is not a valid language tag`,
      ])
    }
  }
  const locale = data.language === undefined ? 'en' : new Intl.Locale(data.language).baseName
  const messageErrors = Object.entries(data.messages ?? {}).flatMap(([id, message]) => {
    const error = findMessageError(id as MessageId, message, locale)
    const node = document.getIn(['messages', id], true) as YamlNode
    return error === undefined ? [] : [`${at(node.range?.[0])}: message '${id}' cannot be formatted: ${error}`]
  })
  if (messageErrors.length) throw new DiagnosticError(messageErrors)
  return {
    name,
    data,
    document,
    lineCounter,
    settings: { root, git: data.git ?? 'auto', include: data.include, exclude: data.exclude },
  }
}

/**
 * Describes a path-backed inventory as an editable composition: directories become mappings and files leaves, in the
 * supplied order, with the recorded root, patterns and Git setting. Nodes without source provenance, paths that are
 * not immediate children of their parent, and directories without children cannot be represented and are rejected.
 */
export function emitComposition(root: IRNode<object>): string {
  const invalid = findPublicationError(root)
  if (invalid) throw new DiagnosticError([`cannot emit a composition: ${invalid}`])
  const tree = root as IRNode<PublicationMetadata>
  const inventory = tree.metadata?.inventory
  if (!inventory)
    throw new DiagnosticError([
      'cannot emit a composition: the input has no portable inventory root',
      '  Read a directory with -4 fs --in-mode tree or literal, from a working directory that reaches it by a relative path.',
    ])
  const document = new YamlDocument(null, { version: '1.2', schema: 'core' })
  const pair = (key: string, value: unknown) =>
    new Pair(new Scalar(key), isNode(value) ? value : document.createNode(value))
  const contents = (node: IRNode<PublicationMetadata>, base: string, indexes: number[]): YAMLMap => {
    const map = new YAMLMap()
    const keys = new Set<string>()
    ;(node.children?.items ?? []).forEach((child, i) => {
      const where = describeNode([...indexes, i], child)
      const source = child.metadata?.source
      if (!source) throw new DiagnosticError([`cannot emit a composition: ${where} has no source path`])
      if (parentPath(source.path) !== base || source.path === '.')
        throw new DiagnosticError([
          `cannot emit a composition: ${where} at '${source.path}' is not an immediate child of '${base}'`,
        ])
      const key = posix.basename(source.path)
      if (keys.has(key)) throw new DiagnosticError([`cannot emit a composition: '${source.path}' appears twice`])
      keys.add(key)
      const items = child.children?.items ?? []
      if (source.kind === 'file' && items.length)
        throw new DiagnosticError([`cannot emit a composition: file ${where} has children`])
      if (source.kind === 'directory' && !items.length)
        throw new DiagnosticError([`cannot emit a composition: directory ${where} has no children`])
      const value = source.kind === 'file' ? new YAMLMap() : contents(child, source.path, [...indexes, i])
      if (child.title !== undefined && child.title !== key) {
        const meta = document.createNode({ title: child.title })
        meta.flow = true
        value.items.unshift(pair('', meta))
      }
      map.items.push(pair(key, source.kind === 'file' && !value.items.length ? new Scalar(null) : value))
    })
    return map
  }
  const top = new YAMLMap()
  if (tree.title !== undefined) top.items.push(pair('title', tree.title))
  if (inventory.root !== '.') top.items.push(pair('root', inventory.root))
  if (inventory.include) top.items.push(pair('include', [...inventory.include]))
  if (inventory.exclude) top.items.push(pair('exclude', [...inventory.exclude]))
  if (inventory.git !== 'auto') top.items.push(pair('git', inventory.git))
  top.items.push(pair('contents', contents(tree, '.', [])))
  document.contents = top
  return document.toString({ nullStr: '', singleQuote: true, lineWidth: 0 })
}

interface Occurrence {
  where: string
  trail: string
}

/**
 * Resolves a loaded composition against the corpus at its root: every level becomes an ordered node in reading order,
 * files carry their exact text, and presentation preferences are materialized on each occurrence.
 */
export function resolveComposition(loaded: LoadedComposition, corpus: Corpus): IRNode<PublicationMetadata> {
  const { data, document, lineCounter, name } = loaded
  const style = { duplicates: false, exhaustive: false, hierarchy: 'strict' as Hierarchy, ...data.style }
  const resolver = new CorpusResolver(corpus)
  const diagnostics: string[] = []
  const referenced = new Map<string, Occurrence>()
  const at = (node: YamlNode | null | undefined) => {
    const offset = node?.range?.[0]
    if (offset === undefined) return name
    const { line, col } = lineCounter.linePos(offset)
    return `${name}:${line}:${col}`
  }
  const report = (occurrence: Occurrence, ...lines: string[]) =>
    diagnostics.push([`${occurrence.where}: ${occurrence.trail}`, ...lines.map(line => `  ${line}`)].join('\n'))

  const levels = (map: YAMLMap, base: string, trail: readonly string[], inherited: Presentation) => {
    const items: IRNode<PublicationMetadata>[] = []
    for (const pair of map.items as Pair<YamlNode, YamlNode | null>[]) {
      const key = String((pair.key as { value: unknown }).value)
      if (key === '') continue
      const node = level(key, pair, base, [...trail, key], inherited)
      if (node) items.push(node)
    }
    return items
  }

  const level = (
    key: string,
    pair: Pair<YamlNode, YamlNode | null>,
    base: string,
    trail: readonly string[],
    inherited: Presentation
  ): IRNode<PublicationMetadata> | undefined => {
    const occurrence = { where: at(pair.key), trail: trail.join(' / ') }
    const value = isMap(pair.value) ? pair.value : undefined
    const meta = (value?.get('') as YAMLMap | undefined)?.toJS(document) as LevelMetadata | undefined
    const childCount = value ? value.items.filter(p => (p.key as { value: unknown }).value !== '').length : 0
    const presentation: Presentation = { ...inherited }
    for (const property of InheritedPresentation)
      if (meta?.presentation?.[property] !== undefined) presentation[property] = meta.presentation[property]
    const local: Presentation = {
      ...presentation,
      ...(meta?.presentation?.pageBreakBefore !== undefined && { pageBreakBefore: meta.presentation.pageBreakBefore }),
    }
    const metadata: PublicationMetadata = Object.keys(local).length ? { presentation: local } : {}
    const node: IRNode<PublicationMetadata> = { title: meta?.title ?? key, metadata }

    if (meta?.path === null) {
      if (meta.content) report(occurrence, 'content hints apply to files only')
      if (!childCount) report(occurrence, 'an editorial level (path: null) needs at least one child')
      node.children = { ordered: true, items: value ? levels(value, base, trail, presentation) : [] }
      return finish(node)
    }
    const expression = meta?.path ?? key
    const expressionError = checkExpression(expression)
    if (expressionError) return void report(occurrence, `path '${expression}': ${expressionError}`)
    const path = joinPath(base, expression)
    if (path === undefined) return void report(occurrence, `path '${expression}' resolves outside the root`)
    const resolution = path === expression ? `path '${path}'` : `path '${expression}' resolves to '${path}'`
    const related =
      style.hierarchy === 'strict'
        ? parentPath(path) === base
        : style.hierarchy === 'descendants'
          ? isBelow(path, base)
          : true
    if (!related)
      return void report(
        occurrence,
        resolution,
        style.hierarchy === 'strict'
          ? `strict hierarchy requires an immediate child of '${base}'`
          : `descendants hierarchy requires a path below '${base}'`
      )
    const lookup = resolver.lookup(path)
    if ('error' in lookup) return void report(occurrence, resolution, lookup.error)
    const { kind } = lookup.entry
    if (kind === 'file') {
      if (childCount) return void report(occurrence, resolution, 'a file cannot have child levels')
      const previous = referenced.get(path)
      if (previous && !style.duplicates)
        return void report(
          occurrence,
          `${resolution} is already referenced at ${previous.where} (${previous.trail})`,
          'Give one occurrence another place, or allow repeated files with style.duplicates.'
        )
      if (!previous) referenced.set(path, occurrence)
      let content: string | undefined
      try {
        content = decodeText(corpus.read(path))
        if (content === undefined) report(occurrence, resolution, 'the file is not valid UTF-8 text')
      } catch (error) {
        report(
          occurrence,
          resolution,
          `cannot read the file: ${error instanceof Error ? error.message : String(error)}`
        )
      }
      node.content = content
      metadata.source = { kind: 'file', path }
      if (meta?.content) metadata.content = meta.content
      return finish(node)
    }
    if (kind !== 'directory') return void report(occurrence, resolution, 'not a regular file or directory')
    if (meta?.content) report(occurrence, 'content hints apply to files only')
    if (!childCount)
      return void report(
        occurrence,
        resolution,
        'a directory level needs at least one child; list the files it contains'
      )
    metadata.source = { kind: 'directory', path }
    node.children = { ordered: true, items: levels(value!, path, trail, presentation) }
    return finish(node)
  }

  const finish = (node: IRNode<PublicationMetadata>) => {
    if (node.metadata && !Object.keys(node.metadata).length) delete node.metadata
    return node
  }

  const rootPresentation: Presentation = {}
  for (const property of InheritedPresentation)
    if (data.presentation?.[property] !== undefined) rootPresentation[property] = data.presentation[property]
  const items = levels(document.get('contents', true) as YAMLMap, '.', [], rootPresentation)

  if (style.exhaustive) {
    try {
      const missing = discover(resolver, loaded.settings).files.filter(path => !referenced.has(path))
      if (missing.length)
        diagnostics.push(
          [
            `${name}: incomplete composition`,
            ...missing.map(path => `  Missing eligible path '${path}'`),
            '  Add an occurrence or change the coverage filters.',
          ].join('\n')
        )
    } catch (error) {
      if (!(error instanceof DiagnosticError)) throw error
      diagnostics.push([`${name}: cannot verify coverage`, ...error.diagnostics.map(d => `  ${d}`)].join('\n'))
    }
  }
  if (diagnostics.length) throw new DiagnosticError(diagnostics)

  const facts: DocumentFacts = {
    ...(data.authors && { authors: data.authors }),
    ...(data.date !== undefined && { date: data.date }),
    ...(data.description !== undefined && { description: data.description }),
    ...(data.language !== undefined && { language: data.language }),
    ...(data.messages && Object.keys(data.messages).length && { messages: data.messages }),
  }
  const metadata: PublicationMetadata = {
    ...(Object.keys(facts).length && { document: facts }),
    ...(data.navigation && Object.keys(data.navigation).length && { navigation: data.navigation }),
    ...(Object.keys(rootPresentation).length && { presentation: rootPresentation }),
  }
  return {
    ...(data.title !== undefined && { title: data.title }),
    ...(Object.keys(metadata).length && { metadata }),
    children: { ordered: true, items },
  }
}
