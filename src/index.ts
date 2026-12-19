import type { AnyMetadata } from './core/Json.js'
// majas API: type-aware, format-agnostic conversion

import type IRNode from './core/IRNode.js'
import type Document from './core/Document.js'
import type { Format, Options, OptionsSchema } from './core/Format.js'

import formats from './core/formats.js'
import type { JsonShape, Recognized } from './core/Json.js'
import { builtinPreamble, emitTypst as emitTypstProgram } from './formats/Typst.js'
import { inventory, type InventoryOptions } from './discovery.js'
import {
  emitComposition as emitCompositionText,
  loadComposition,
  resolveComposition,
  type CompositionSettings,
} from './formats/Composition.js'
import type { Corpus } from './corpus.js'
import type { PublicationMetadata } from './publication.js'
import Markdown from './formats/Markdown.js'
import IR from './formats/IR.js'
import Filesystem from './formats/Filesystem.js'
import * as Nul from './formats/Nul.js'
import type { Options as MarkdownOptions } from './formats/Markdown.js'
import type { FSTreeNode, Options as FilesystemOptions } from './formats/Filesystem.js'
import type { FSTree } from './fstree.js'

export const Formats = formats

export { inferFormat, findFormat } from './util/misc.js'

export function parseMarkdown(input: string, options?: Partial<MarkdownOptions>): Document {
  return new Markdown(formats[1], options).parse(input)
}

export function emitMarkdown(document: Document<AnyMetadata>, options?: Partial<MarkdownOptions>): string {
  return new Markdown(formats[1], options).emit(document)
}

export function parseIR(input: string): Document {
  return new IR(formats[0]).parse(input)
}

export function emitIR(document: Document<AnyMetadata>, space?: string | number): string {
  return new IR(formats[0], space).emit(document)
}

export function parseFilesystem(input: FSTreeNode, options?: Partial<FilesystemOptions>): Document {
  return new Filesystem(formats[2], options).parse(input)
}

export function emitFilesystem(document: Document<AnyMetadata>, options?: Partial<FilesystemOptions>): FSTree {
  return new Filesystem(formats[2], options).emit(document)
}

/** Inventories a corpus as an ordered tree with path provenance; literal mode adds the exact text of each file. */
export function parseInventory(corpus: Corpus, options: InventoryOptions): Document<PublicationMetadata> {
  return { format: formats[2], root: inventory(corpus, options) }
}

/**
 * Resolves a YAML composition. `corpus` opens the corpus for the composition's root and Git setting; the root is a
 * relative path the caller interprets, for instance against a working directory.
 */
export function parseComposition(
  text: string,
  corpus: (settings: CompositionSettings) => Corpus,
  name?: string
): Document<PublicationMetadata> {
  const loaded = loadComposition(text, name)
  return { format: formats[4], root: resolveComposition(loaded, corpus(loaded.settings)) }
}

/** Describes a filesystem inventory, as produced by `parseInventory`, as an editable YAML composition. */
export function emitComposition(document: Document<AnyMetadata>): string {
  return emitCompositionText(document.root)
}

/**
 * Emits a standalone Typst program for a document. `preamble` is the complete preamble source; it defaults to the
 * built-in `default` preamble. No file is read and Typst is not invoked.
 */
export function emitTypst<M extends JsonShape<M> & Recognized<M, PublicationMetadata>>(
  document: Document<M>,
  options?: { preamble?: string }
): string {
  return emitTypstProgram(document.root, options?.preamble ?? builtinPreamble('default'))
}

export { builtinPreamble, BuiltinPreambles } from './formats/Typst.js'
export type { CompositionSettings } from './formats/Composition.js'
export { treeCorpus } from './corpus.js'
export type { Corpus, CorpusEntry, EntryKind } from './corpus.js'
export type { InventoryOptions } from './discovery.js'
export { default as DiagnosticError } from './core/DiagnosticError.js'

export function parseNul(): Document {
  return Nul.parse(formats[3])
}

export { emit as emitNul } from './formats/Nul.js'

export type { AnyMetadata, JsonObject, JsonPrimitive, JsonShape, JsonValue, Recognized } from './core/Json.js'
export type {
  ContentHints,
  DocumentFacts,
  InventoryRecord,
  Navigation,
  Presentation,
  PublicationMetadata,
  SourceRecord,
} from './publication.js'
export { findPublicationError, validatePublication } from './publication.js'

export type { IRNode, Document, Format, Options, OptionsSchema, MarkdownOptions, FilesystemOptions, FSTreeNode, FSTree }
