import type { AnyMetadata } from '../core/Json.js'
import type Document from '../core/Document.js'
import type { Format } from '../core/Format.js'

export function parse(format: Format): Document {
  return { format, root: {} }
}

export const emit: (document: Document<AnyMetadata>) => string = () => ''
