import type { AnyMetadata } from './Json.js'
import type { JSONSchema } from 'json-schema-to-ts'
import type { Raw } from './Formatter.js'
import type Document from './Document.js'
import type IRNode from './IRNode.js'

export type OptionValue = string | number | true | readonly (string | number)[]

export type Options = Partial<Record<string, OptionValue>>

export type OptionsSchema = Record<string, JSONSchema>

export interface InputPipeline {
  parse(input: Raw): Promise<Document<AnyMetadata>>
  /** Whether a file created at this absolute path would become part of the input this pipeline just read. */
  claims?(path: string): Promise<boolean>
}

export interface OutputPipeline {
  emit(output: Document<AnyMetadata>, location: string | undefined, trailingNewline?: boolean): Promise<void>
}

export interface InputCapability {
  accepts: string
  options: OptionsSchema
  ignoresInput?: true
  create(options: Readonly<Options>): InputPipeline
}

export interface OutputCapability {
  emits: string
  options: OptionsSchema
  create(options: Readonly<Options>): OutputPipeline
}

export interface Format {
  displayName: string
  aliases: readonly string[]
  fileExtensions: readonly string[]
  /** Present when the format can be read. */
  input?: InputCapability
  /** Present when the format can be written. */
  output?: OutputCapability
  serializeSection?: (node: IRNode<AnyMetadata>, relativeHeadings: boolean) => string
  canOmitSectionContent?: (node: IRNode<AnyMetadata>, depth: number) => boolean
}
