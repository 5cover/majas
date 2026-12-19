/**
 * Modify a string a little as possible until it doesn't equal any string from a list
 * @param individual Individual string that must be unique
 * @param inCrowd Population of strings that must not include the modified individual
 * @returns The individual or it modified as little as possible to be unique from crowd in an implementation-defined manner.
 */
export function ensureTrailingNewline(value: string): string {
  return value.endsWith('\n') ? value : value + '\n'
}

/** Compares strings by Unicode code point, independently of locale. */
export function compareCodePoints(a: string, b: string): number {
  const left = Array.from(a, c => c.codePointAt(0)!)
  const right = Array.from(b, c => c.codePointAt(0)!)
  for (let i = 0; i < Math.min(left.length, right.length); i++) if (left[i] !== right[i]) return left[i] - right[i]
  return left.length - right.length
}

export function uniqify(individual: string, inCrowd: (candidate: string) => boolean) {
  let n = 1
  let modividual = individual
  while (inCrowd(modividual)) {
    modividual = `${individual} (${n++})`
  }
  return modividual
}
