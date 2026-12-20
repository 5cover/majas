import { readFileSync } from 'fs'

/**
 * Reads a Typst template shipped with the package, relative to `templates/`. Templates are package source like the
 * code itself; replace this helper with `import ... with { type: 'text' }` once text imports are standard.
 */
export function template(path: string): string {
  return readFileSync(new URL(`../templates/${path}`, import.meta.url), 'utf8')
}
