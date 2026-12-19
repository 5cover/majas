export type JsonPrimitive = string | number | boolean | null
export type JsonValue = JsonPrimitive | readonly JsonValue[] | JsonObject
/** A JSON object. An `undefined` property is equivalent to an absent one. */
export interface JsonObject {
  readonly [key: string]: JsonValue | undefined
}

type JsonShapeValue<T> = T extends JsonValue
  ? T
  : T extends readonly unknown[]
    ? { readonly [I in keyof T]: JsonShapeValue<T[I]> }
    : T extends (...args: never) => unknown
      ? never
      : T extends object
        ? JsonShape<T>
        : never

/**
 * The JSON-compatible counterpart of an object type, used as a constraint: `M extends JsonShape<M>` holds when `M`
 * only contains JSON values, including through named interfaces and optional properties.
 */
export type JsonShape<T> = {
  readonly [K in keyof T]: undefined extends T[K]
    ? JsonShapeValue<Exclude<T[K], undefined>> | undefined
    : JsonShapeValue<T[K]>
}

/** Metadata of any shape, for consumers that do not inspect metadata or that validate it at runtime. */
export type AnyMetadata = object

/**
 * Constrains metadata `M` to agree with the recognized vocabulary `P` on every property they share. Generic JSON
 * objects carry no static facts and are accepted; their recognized properties must be validated at runtime.
 */
export type Recognized<M, P> = string extends keyof M ? unknown : Pick<P, keyof P & keyof M>

/**
 * Checks that a value is JSON data that serializes without changing meaning, and returns a description of the first
 * offending property, or `undefined`. Shared acyclic references are allowed.
 */
export function findJsonError(value: unknown, path: string, requireObject = true): string | undefined {
  const ancestors = new Set<object>()
  const check = (value: unknown, path: string): string | undefined => {
    switch (typeof value) {
      case 'string':
      case 'boolean':
        return undefined
      case 'number':
        return Number.isFinite(value) ? undefined : `${path}: ${String(value)} is not a finite number`
      case 'object':
        break
      default:
        return `${path}: ${typeof value} is not a JSON value`
    }
    if (value === null) return undefined
    if (ancestors.has(value)) return `${path}: cyclic reference`
    const prototype: unknown = Object.getPrototypeOf(value)
    if (Array.isArray(value) ? prototype !== Array.prototype : prototype !== Object.prototype && prototype !== null)
      return `${path}: instance of ${value.constructor?.name ?? 'an unknown class'} is not a JSON value`
    if (typeof (value as { toJSON?: unknown }).toJSON === 'function')
      return `${path}: custom toJSON serialization is not supported`
    if (Object.getOwnPropertySymbols(value).length) return `${path}: symbol-keyed properties are not JSON data`
    ancestors.add(value)
    try {
      if (Array.isArray(value)) {
        for (let i = 0; i < value.length; i++) {
          if (!(i in value) || value[i] === undefined) return `${path}[${i}]: array elements must be defined`
          const error = check(value[i], `${path}[${i}]`)
          if (error) return error
        }
      } else {
        for (const [key, property] of Object.entries(value)) {
          if (property === undefined) continue
          const error = check(property, `${path}${propertyAccess(key)}`)
          if (error) return error
        }
      }
    } finally {
      ancestors.delete(value)
    }
    return undefined
  }
  if (requireObject && (typeof value !== 'object' || value === null || Array.isArray(value)))
    return `${path}: must be a JSON object`
  return check(value, path)
}

export function propertyAccess(key: string) {
  return /^[A-Za-z_$][\w$]*$/.test(key) ? `.${key}` : `[${JSON.stringify(key)}]`
}
