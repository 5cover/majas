import type { AnyMetadata } from '../core/Json.js'
import type Document from '../core/Document.js'
import { type Format } from '../core/Format.js'
import { Ajv } from 'ajv'
import { findMetadataError, IRNodeSchema, normalize } from '../core/IRNode.js'
import type IRNode from '../core/IRNode.js'
import { FormatterBase } from '../core/Formatter.js'

const validateIRNode = new Ajv().compile(IRNodeSchema)

export default class IR extends FormatterBase<string> {
  constructor(
    format: Format,
    private readonly space?: string | number
  ) {
    super(format)
  }
  override parseImpl(input: string) {
    const root: unknown = JSON.parse(input)
    if (!validateIRNode(root)) throw this.error(input, 'invalid IRNode structure', validateIRNode.errors)
    const metadataError = findMetadataError(root as IRNode)
    if (metadataError) throw this.error(input, metadataError)
    return root as IRNode
  }
  override emit(output: Document<AnyMetadata>): string {
    const metadataError = findMetadataError(output.root)
    if (metadataError) throw new Error(`Cannot serialize IR: ${metadataError}`)
    return JSON.stringify(normalize(output.root), null, this.space)
  }
}
