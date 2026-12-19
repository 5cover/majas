import picomatch from 'picomatch'

/**
 * Discovery patterns use picomatch syntax, matched case-sensitively against normalized root-relative paths with `/`
 * separators. Names beginning with a dot match like any other name.
 */
const options: picomatch.PicomatchOptions = { dot: true, windows: false, strictBrackets: true, nonegate: true }

export type Matcher = (path: string) => boolean

/** Compiles a pattern, or returns why it is invalid. */
export function compileGlob(pattern: string): Matcher | string {
  try {
    return picomatch(pattern, options)
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}

export interface Selection {
  /** Absent selects every candidate; an empty list selects none. */
  include?: readonly string[]
  exclude?: readonly string[]
}

/** Compiles a selection into a predicate. Includes form a union and excludes win. */
export function compileSelection(selection: Selection): ((path: string) => boolean) | string[] {
  const errors: string[] = []
  const compile = (patterns: readonly string[] | undefined, kind: string) =>
    patterns?.map(pattern => {
      const matcher = compileGlob(pattern)
      if (typeof matcher === 'string') errors.push(`invalid ${kind} pattern ${JSON.stringify(pattern)}: ${matcher}`)
      return typeof matcher === 'string' ? () => false : matcher
    })
  const include = compile(selection.include, 'include')
  const exclude = compile(selection.exclude, 'exclude') ?? []
  if (errors.length) return errors
  return path => (include === undefined || include.some(m => m(path))) && !exclude.some(m => m(path))
}
