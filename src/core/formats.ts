import * as Filesystem from '../formats/Filesystem.js'
import * as IR from '../formats/IR.js'
import * as Markdown from '../formats/Markdown.js'
import * as Nul from '../formats/Nul.js'
import type { Format, Options, OptionsSchema } from './Format.js'
import { Ajv, type Schema } from 'ajv'
import { wrapValidatorAsTypeGuard } from 'json-schema-to-ts'
import { decodeRawInput } from './Formatter.js'
import * as fstree from '../fstree.js'
import { stdout } from 'process'
import { createWriteStream } from 'fs'
import squrlyFormat from 'squrly-format'
import { map } from '../util/misc.js'
import { ensureTrailingNewline } from '../util/string.js'

const ajv = new Ajv({
  useDefaults: true,
})
const validate = wrapValidatorAsTypeGuard((schema, data) => ajv.validate(schema, data))

const encoding = {
  enum: [
    'ascii',
    'utf8',
    'utf-8',
    'utf16le',
    'utf-16le',
    'ucs2',
    'ucs-2',
    'base64',
    'base64url',
    'latin1',
    'binary',
    'hex',
  ] satisfies BufferEncoding[],
  description: 'text encoding to use',
  default: 'utf-8',
} as const

const optionSchemas = {
  ir: {
    encoding,
    space: {
      oneOf: [
        {
          type: 'string',
        },
        { type: 'integer', minimum: 0 },
      ],
      description:
        'Adds indentation, white space, and line break characters to the output JSON text to make it easier to read. Same syntax as the JSON.stringify space argument',
    },
  },
  md: {
    encoding,
    html: {
      type: 'boolean',
      description: 'Parse or emit generated accessible HTML headings beyond level six.',
      default: false,
    },
    title: {
      enum: ['match', 'filename', 'heading'],
      description:
        'Choose the filesystem filename or stored heading as title, or require a match. Filename mode and renamed paths may not round-trip.',
      default: 'match',
    },
    depth: {
      enum: Markdown.HeadingDepths,
      description:
        'Maximum depth of headings to parse. Headings deeper than this limit will be included as regular content.',
      default: Markdown.DefaultOptions.depth,
    },
  },
  fs: {
    encoding,
    order: {
      enum: ['check', 'nums', 'ignore'],
      default: 'check',
      description:
        'Order sections: check lexicographic order, add numeric prefixes, or ignore order (not roundtrippable).',
    },
    content: {
      type: 'string',
      description:
        'Full content filename for input and output; input otherwise detects a single content file with any extension.',
    },
    relative: {
      type: 'boolean',
      description:
        'Emit titled files with an H1 and rebase contained headings (not roundtrippable for original heading depths).',
      default: false,
    },
    newline: {
      type: 'boolean',
      description:
        'Remove one trailing line ending from input files (may change content). Output uses the global newline setting.',
      default: false,
    },
    basedir: {
      type: 'string',
      description:
        'Wrap the emitted filesystem tree in this directory; non-default values are not automatically reversed.',
      default: Filesystem.DefaultOptions.baseDirname,
    },
    basefile: {
      type: 'string',
      description: 'Content file basename. Extension not included; use content for an explicit filename.',
      default: Filesystem.DefaultOptions.baseFilename,
    },
    replace: {
      type: 'string',
      description:
        'String to replace invalid filename characters. Requires Markdown heading title policy to recover original titles.',
    },
    header: {
      type: 'string',
      description:
        'Symmetric squrly-format prefix for file headers. {title} is the node title, {index} its index and {n} a newline. Renamed titles can prevent reversal.',
    },
    filename: {
      type: 'string',
      description:
        'squrly-format replacement pattern for file names. Renaming may require Markdown heading title policy to recover titles.',
    },
  },
} as const satisfies Record<string, Schema>

const formats = [
  {
    displayName: 'IR',
    aliases: [] as string[],
    fileExtensions: [] as string[],
    input: {
      accepts: 'IRNode JSON',
      options: optionSchemas.ir,
      create(options) {
        const o = parseOptions(options, optionSchemas.ir)
        const irFormatter = new IR.default(irFormat())
        return {
          parse: async input => irFormatter.parse(decodeRawInput(input, o.encoding)),
        }
      },
    },
    output: {
      emits: 'IRNode JSON',
      options: optionSchemas.ir,
      create(options) {
        const o = parseOptions(options, optionSchemas.ir)
        const irFormatter = new IR.default(irFormat(), o.space)
        return {
          emit: async (output, location, trailingNewline = true) =>
            textEmit(location, irFormatter.emit(output), trailingNewline),
        }
      },
    },
  },
  {
    displayName: 'Markdown',
    fileExtensions: ['md', 'markdown', 'mdown', 'mkdn', 'mkd', 'mdwn', 'mkdown', 'ron'],
    aliases: ['md'],
    serializeSection: Markdown.serializeSection,
    canOmitSectionContent: Markdown.canOmitSectionContent,
    input: {
      accepts: 'markdown markup text',
      options: optionSchemas.md,
      create(options) {
        const o = parseOptions(options, optionSchemas.md)
        const mdFormatter = new Markdown.default(markdownFormat(), o)
        return {
          parse: async input => mdFormatter.parse(decodeRawInput(input, o.encoding)),
        }
      },
    },
    output: {
      emits: 'markdown markup text',
      options: optionSchemas.md,
      create(options) {
        const o = parseOptions(options, optionSchemas.md)
        const mdFormatter = new Markdown.default(markdownFormat(), o)
        return {
          emit: async (output, location, trailingNewline = true) =>
            textEmit(location, mdFormatter.emit(output), trailingNewline),
        }
      },
    },
  },
  {
    displayName: 'Filesystem',
    aliases: ['fs'],
    fileExtensions: [],
    input: {
      accepts: 'a filesystem path',
      options: optionSchemas.fs,
      create(options) {
        const fsFormatter = new Filesystem.default(filesystemFormat(), filesystemOptions(options))
        const encoding = parseOptions(options, optionSchemas.fs).encoding
        return {
          async parse(input) {
            const title = decodeRawInput(input, encoding, (_, input) => input)
            return fsFormatter.parse({
              title,
              children: fstree.read(title, encoding),
            })
          },
        }
      },
    },
    output: {
      emits: 'a filesystem subtree at the output location or the current directory if unspecified.',
      options: optionSchemas.fs,
      create(options) {
        const fsFormatter = new Filesystem.default(filesystemFormat(), filesystemOptions(options))
        return {
          emit: async (output, location, trailingNewline = true) =>
            fstree.write(fsFormatter.emit(output, false), location ?? '.', trailingNewline),
        }
      },
    },
  },
  {
    displayName: 'Nul',
    aliases: [],
    fileExtensions: [],
    input: {
      accepts: 'no input (any supplied input is ignored)',
      options: {},
      ignoresInput: true,
      create(options) {
        parseOptions(options, {})
        return { parse: async () => Nul.parse(nulFormat()) }
      },
    },
    output: {
      emits: 'an empty string',
      options: {},
      create(options) {
        parseOptions(options, {})
        return { emit: async (output, location) => textEmit(location, Nul.emit(output), false) }
      },
    },
  },
] as const satisfies Format[]

export default formats

function irFormat(): Format {
  return formats[0]
}
function markdownFormat(): Format {
  return formats[1]
}
function filesystemFormat(): Format {
  return formats[2]
}
function nulFormat(): Format {
  return formats[3]
}

function filesystemOptions(options: Readonly<Options>) {
  const o = parseOptions(options, optionSchemas.fs)
  return {
    baseDirname: o.basedir,
    baseFilename: o.basefile,
    contentFilename: o.content,
    order: o.order,
    relativeHeadings: o.relative,
    trailingNewline: o.newline,
    invalidFilenameCharReplacement: o.replace,
    header: map(fmt => (title?: string, index?: number) => squrlyFormat(fmt, { title, index, n: '\n' }), o.header),
    filename: map(fmt => (title: string, index?: number) => squrlyFormat(fmt, { title, index, n: '\n' }), o.filename),
  }
}

async function textEmit(location: string | undefined, output: string, trailingNewline: boolean) {
  const f = location === undefined ? stdout : createWriteStream(location)
  await new Promise<void>((resolve, reject) => {
    f.once('error', reject)
    f.write(trailingNewline ? ensureTrailingNewline(output) : output, error => (error ? reject(error) : resolve()))
  })
  if (f !== stdout)
    await new Promise<void>((resolve, reject) => f.end((error?: Error | null) => (error ? reject(error) : resolve())))
}

function parseOptions<Schema extends OptionsSchema>(options: unknown, schema: Schema) {
  if (validate({ type: 'object', properties: schema, additionalProperties: false } as const, options)) {
    return options
  } else {
    throw new Error(`Invalid options: ${ajv.errorsText(ajv.errors)}: ${JSON.stringify(options)}`)
  }
}
