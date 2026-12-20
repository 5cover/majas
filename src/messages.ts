import { IntlMessageFormat } from 'intl-messageformat'

/**
 * The text majas adds to publications, as ICU MessageFormat strings. Plural forms and numbers follow the CLDR rules
 * of the document language; a composition supplies translations through `messages`.
 */
export const DefaultMessages = {
  files: '{count, plural, one {# file} other {# files}}',
  lines: '{count, plural, one {# line} other {# lines}}',
  fileIndex: 'File index',
  emptyFile: 'Empty file',
  untitled: 'Untitled',
} as const

export type MessageId = keyof typeof DefaultMessages

export type MessageOverrides = Partial<Record<MessageId, string>>

/** Messages formatted with a `count` argument; the others take no argument. */
const counted: ReadonlySet<MessageId> = new Set(['files', 'lines'])

/** Counts selecting every CLDR plural category in common languages, used to check every branch of a message. */
const sampleCounts = [0, 1, 2, 3, 11, 101]

/** Returns why a message cannot be formatted in a locale, or `undefined`. */
export function findMessageError(id: MessageId, message: string, locale: string): string | undefined {
  try {
    const format = new IntlMessageFormat(message, locale)
    if (counted.has(id)) for (const count of sampleCounts) format.format({ count })
    else format.format()
    return undefined
  } catch (error) {
    return error instanceof Error ? error.message.split('\n')[0] : String(error)
  }
}

/** Formats the messages of a document in its locale, with overrides taking precedence over the defaults. */
export class Messages {
  constructor(
    private readonly locale: string,
    private readonly overrides: MessageOverrides = {}
  ) {}

  format(id: MessageId, count?: number): string {
    const format = new IntlMessageFormat(this.overrides[id] ?? DefaultMessages[id], this.locale)
    return String(count === undefined ? format.format() : format.format({ count }))
  }
}
