import type { Format, Options, OptionsSchema } from '../core/Format.js'
import * as p from 'path'
import formats from '../core/formats.js'

export function throwf(e: unknown): never {
  throw e
}

export function map<T, U>(map: (t: T) => U, t: T | undefined) {
  return t === undefined ? undefined : map(t)
}

/**
 * How an option argument is read:
 * - `flag`: takes no value
 * - `list`: takes a raw string value and may be repeated
 * - `text`: takes a raw string value
 * - `any`: takes a value, converted to a number when it looks numeric
 */
export type OptionKind = 'flag' | 'list' | 'text' | 'any'

export interface OptionKinds {
  input(key: string): OptionKind
  output(key: string): OptionKind
}

const anyKind: OptionKinds = { input: () => 'any', output: () => 'any' }

/** Derives option kinds from the option schemas of every format supporting each direction. */
export function optionKinds(formats: readonly Format[]): OptionKinds {
  const kindOf = (schemas: readonly OptionsSchema[], key: string): OptionKind => {
    const declared = schemas.flatMap(schema => (Object.hasOwn(schema, key) ? [schema[key]] : []))
    if (!declared.length) return 'any'
    if (declared.every(s => typeof s === 'object' && s.type === 'boolean')) return 'flag'
    if (declared.every(s => typeof s === 'object' && s.type === 'array')) return 'list'
    if (
      declared.every(
        s =>
          typeof s === 'object' &&
          (s.type === 'string' ||
            (Array.isArray(s.enum) && (s.enum as unknown[]).every(value => typeof value === 'string')))
      )
    )
      return 'text'
    return 'any'
  }
  const input = formats.flatMap(f => (f.input ? [f.input.options] : []))
  const output = formats.flatMap(f => (f.output ? [f.output.options] : []))
  return { input: key => kindOf(input, key), output: key => kindOf(output, key) }
}

/**
 * Extracts input/output format option arguments, removing them from the arrray so Commander can safely parse the remaining arguments.
 * @param args The arguments array
 * @param kinds How each option reads its value. Unknown options take a value.
 * @returns The extracted input an output format options, and the new arguments.
 */
export function preprocessOptionsArgs(args: readonly string[], kinds: OptionKinds = anyKind) {
  const input: Options = {}
  const output: Options = {}
  const option: {
    bag: Options
    key?: string
    kind?: OptionKind
  } = { bag: input }
  let processOptions = true
  const newArgs: string[] = []
  for (const arg of args) {
    if (arg === '--') {
      processOptions = false
    }
    if (
      processOptions &&
      (detectPrefix(arg, input, '-i', kinds.input) ||
        detectPrefix(arg, input, '--in-', kinds.input) ||
        detectPrefix(arg, output, '-o', kinds.output) ||
        detectPrefix(arg, output, '--out-', kinds.output))
    ) {
      /* empty */
    } else if (arg === '-n' || arg === '--no-newline') {
      option.key = undefined
      newArgs.push(arg)
    } else if (option.key !== undefined) {
      if (option.kind === 'list') {
        const previous = option.bag[option.key]
        option.bag[option.key] = [...(Array.isArray(previous) ? previous : []), arg]
      } else if (option.kind === 'text') {
        option.bag[option.key] = arg
      } else {
        const argNumber = parseFloat(arg)
        option.bag[option.key] = isNaN(argNumber) ? arg : argNumber
      }
      option.key = undefined
    } else {
      newArgs.push(arg)
    }
  }
  return {
    input,
    output,
    args: newArgs,
  }

  function detectPrefix(arg: string, bag: Options, prefix: string, kindOf: (key: string) => OptionKind) {
    if (!arg.startsWith(prefix) || arg.length <= prefix.length) return false
    const key = arg.slice(prefix.length)
    const kind = kindOf(key)
    option.bag = bag
    option.kind = kind
    if (kind === 'flag') {
      bag[key] = true
      option.key = undefined
    } else {
      option.key = key
      if (kind !== 'list' || !Array.isArray(bag[key])) bag[key] = true
    }
    return true
  }
}

const te = new TextEncoder()
export async function readFromStdin() {
  return new Promise((resolve, reject) => {
    const chunks: Uint8Array[] = []

    process.stdin.on('data', chunk => {
      chunks.push(typeof chunk === 'string' ? te.encode(chunk) : chunk)
    })

    process.stdin.on('end', () => {
      resolve(Buffer.concat(chunks))
    })

    process.stdin.on('error', reject)
  })
}

export function inferFormat(path: string): Format | undefined {
  const ext = p.extname(path).slice(1)
  for (const format of formats) {
    if ((format.fileExtensions as string[]).includes(ext)) {
      return format
    }
  }
  return undefined
}

export function findFormat(name: string): Format | undefined {
  name = name.toLowerCase()
  for (const format of formats) {
    if (format.displayName.toLowerCase() == name || (format.aliases as string[]).includes(name)) return format
  }
  return undefined
}

export function normalizePartial<T>(defaults: Readonly<T>, config?: Readonly<Partial<T>>): T {
  const result: T = { ...defaults }
  if (config) {
    for (const [k, v] of Object.entries(config)) {
      if (v !== undefined) {
        result[k as keyof T] = v as T[keyof T]
      }
    }
  }
  return result
}
