import type { Format } from './Format.js'
import type IRNode from './IRNode.js'
import type { JsonObject, JsonShape } from './Json.js'

export default interface Document<M extends JsonShape<M> = JsonObject> {
  format: Format
  root: IRNode<M>
}
