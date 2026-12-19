import type { Schema } from 'ajv'
import { findJsonError, type JsonObject, type JsonShape } from './Json.js'

/**
 * A node in the intermediate representation (IR) tree used by majas.
 *
 * This structure abstracts the hierarchy of formats like Markdown, JSON, XML, and filesystem trees.
 */
export default interface IRNode<M extends JsonShape<M> = JsonObject> {
  /**
   * Optional label for the node.
   *
   * - Represents keys in JSON, tag names in XML, headings in Markdown, or filenames in a directory.
   * - Empty string title is allowed.
   *
   * absent <=> undefined
   */
  title?: string

  headingSource?: string

  /**
     * Optional content of the node as a string.
     *
     * - Always stringified (even if the original data was a number, boolean, etc.).
     * - Empty string content is allowed.

     * absent <=> undefined
     */
  content?: string

  /**
   * Ordered list of child nodes.
   *
   * - May be undefined, meaning the node has no children.
   *
   * absent <=> undefined <=> { ordered: true, items: [] } <=> { ordered: false, items: [] }
   */
  children?: OrderableArray<M>

  /**
   * Optional JSON-compatible metadata, typed by `M`.
   *
   * - A present empty object is distinct from absent metadata.
   * - Adapters ignore namespaces they do not understand and validate the ones they recognize.
   *
   * absent <=> undefined
   */
  metadata?: M
}

/**
 * Normalizes an IRNode to a consistent, minimal representation of the same semantics.
 * May mutate @p node and its children and returns it.
 */
export function normalize<N extends IRNode<object>>(node: N): N {
  if (node.title === undefined) delete node.title
  if (node.content === undefined) delete node.content
  if (node.metadata === undefined) delete node.metadata
  if (node.children === undefined || node.children.items.length === 0) delete node.children
  else node.children.items.forEach(normalize)
  return node
}

/** Describes a node by its child index path from the root, and its title when present. */
export function describeNode(indexes: readonly number[], node: IRNode<object>) {
  return `node ${indexes.length ? indexes.map(i => `/${i}`).join('') : '/'}${node.title !== undefined ? ` (${JSON.stringify(node.title)})` : ''}`
}

/** Finds the first node whose metadata is not JSON data that serializes without changing meaning. */
export function findMetadataError(root: IRNode<object>): string | undefined {
  const pending: [IRNode<object>, number[]][] = [[root, []]]
  for (let entry = pending.pop(); entry; entry = pending.pop()) {
    const [node, indexes] = entry
    if (node.metadata !== undefined) {
      const error = findJsonError(node.metadata, 'metadata')
      if (error) return `${describeNode(indexes, node)}: ${error}`
    }
    const items = node.children?.items ?? []
    for (let i = items.length - 1; i >= 0; i--) pending.push([items[i], [...indexes, i]])
  }
  return undefined
}

export interface OrderableArray<M extends JsonShape<M> = JsonObject> {
  /**
   * Indicates whether the order of `items` is semantically meaningful.
   *
   * - `true` for JSON arrays, XML elements, Markdown lists, etc.
   * - `false` for JSON objects, unordered sets, or filesystem folders.
   */
  ordered: boolean
  items: readonly IRNode<M>[]
}
export const IRNodeSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    title: {
      type: 'string',
    },
    headingSource: {
      type: 'string',
    },
    content: {
      type: 'string',
    },
    metadata: {
      type: 'object',
    },
    children: {
      type: 'object',
      properties: {
        ordered: {
          type: 'boolean',
        },
        items: {
          type: 'array',
          items: {
            $ref: '#',
          },
        },
      },
      required: ['ordered', 'items'],
    },
  },
} as const satisfies Schema
