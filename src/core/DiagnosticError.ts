/**
 * A failure explained by one or more actionable diagnostics, reported without a stack trace by the CLI.
 */
export default class DiagnosticError extends Error {
  constructor(readonly diagnostics: readonly string[]) {
    super(diagnostics.join('\n'))
    this.name = 'DiagnosticError'
  }
}
