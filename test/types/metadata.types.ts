// Compile-time fixtures for metadata typing, checked by `tsc --noEmit`. Nothing here runs.
import type {
  AnyMetadata,
  Document,
  IRNode,
  JsonObject,
  JsonShape,
  PublicationMetadata,
  Recognized,
} from '../../src/index.js'
import { emitIR, emitMarkdown, emitTypst, parseIR } from '../../src/index.js'

interface Review {
  review: { status: 'open' | 'closed'; tags?: readonly string[]; notes: { line: number; text: string | null }[] }
}

interface Conflicting {
  source: { kind: 'blob'; path: string }
}

declare function understandsPublication<M extends JsonShape<M> & Recognized<M, PublicationMetadata>>(
  document: Document<M>
): void

export function fixtures(
  publication: Document<PublicationMetadata>,
  extended: Document<PublicationMetadata & Review>,
  parseMarkdownLike: Document
) {
  // Existing callers construct nodes without metadata.
  const plain: IRNode = { title: 'a', content: 'b', children: { ordered: true, items: [{ title: 'c' }] } }
  const json: IRNode<JsonObject> = { metadata: { anything: [1, 'two', { three: null }] } }
  const typed: IRNode<PublicationMetadata> = {
    metadata: { source: { kind: 'file', path: 'a.py' }, presentation: { lineNumbers: true } },
    children: { ordered: true, items: [{ metadata: { content: { language: 'python' } } }] },
  }
  void [plain, json, typed]

  // Producers feed narrower or metadata-agnostic consumers.
  understandsPublication(publication)
  understandsPublication(extended)
  understandsPublication(parseIR('{}'))
  emitMarkdown(extended)
  emitIR(extended)
  emitTypst(extended)
  emitTypst(parseIR('{}'))
  emitTypst(parseMarkdownLike)
  const anyMetadata: Document<AnyMetadata> = extended
  void anyMetadata

  // @ts-expect-error a conflicting definition of a recognized field
  understandsPublication({} as Document<Conflicting>)
  // @ts-expect-error a conflicting definition of a recognized field
  emitTypst({} as Document<Conflicting>)
  // @ts-expect-error functions are not JSON
  const fn: IRNode<{ f: () => void }> = {}
  // @ts-expect-error class instances are not JSON
  const date: IRNode<{ d: Date }> = {}
  // @ts-expect-error big integers are not JSON
  const big: IRNode<{ b: bigint }> = {}
  // @ts-expect-error arrays cannot hold undefined
  const holes: IRNode<{ a: (string | undefined)[] }> = {}
  // @ts-expect-error default metadata is JSON
  const literal: IRNode = { metadata: { f: () => 1 } }
  // @ts-expect-error parsed metadata values are generic JSON, not publication records
  const source: PublicationMetadata['source'] = parseIR('{}').root.metadata?.source
  void [fn, date, big, holes, literal, source]
}
