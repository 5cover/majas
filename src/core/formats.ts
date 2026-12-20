import * as Filesystem from '../formats/Filesystem.js'
import * as IR from '../formats/IR.js'
import * as Markdown from '../formats/Markdown.js'
import * as Nul from '../formats/Nul.js'
import type { Format, InputPipeline, Options, OptionsSchema } from './Format.js'
import DiagnosticError from './DiagnosticError.js'
import { inventory } from '../discovery.js'
import { openDiskCorpus, portableRoot, type DiskCorpus } from '../diskCorpus.js'
import { compileSelection, type Selection } from '../glob.js'
import { decodeText } from '../corpus.js'
import * as Composition from '../formats/Composition.js'
import * as Typst from '../formats/Typst.js'
import { relative, resolve, sep } from 'path'
import isPathInside from 'is-path-inside'
import { Ajv, type Schema } from 'ajv'
import { wrapValidatorAsTypeGuard } from 'json-schema-to-ts'
import { decodeRawInput } from './Formatter.js'
import * as fstree from '../fstree.js'
import { stdout } from 'process'
import { readFile, writeFile } from 'fs/promises'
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

const patternList = (description: string) => ({ type: 'array', items: { type: 'string' }, description }) as const

const typstOptions = {
  preamble: {
    enum: Typst.BuiltinPreambles,
    description: `Built-in preamble: ${Typst.BuiltinPreambles.join(', ')}.`,
    default: 'default',
  },
  'preamble-file': {
    type: 'string',
    description:
      'Embed this complete Typst preamble instead of a built-in one. It must define every function of the preamble contract.',
  },
} as const satisfies OptionsSchema

const fsDiscoveryOptions = {
  include: patternList(
    'Discovery pattern selecting root-relative file paths (picomatch syntax; dotfiles match). Without any, every file is selected.'
  ),
  exclude: patternList('Discovery pattern removing selected file paths; excludes win over includes.'),
  'no-git': {
    type: 'boolean',
    description: 'Do not filter discovery with Git, which otherwise omits ignored untracked files.',
  },
} as const satisfies OptionsSchema

const discoveryOptions = Object.keys(fsDiscoveryOptions)

const fsInputOptions = {
  ...optionSchemas.fs,
  'content-file': optionSchemas.fs.content,
  content: {
    type: 'boolean',
    description: 'Read file contents. By default only paths are read.',
  },
  document: {
    type: 'boolean',
    description: 'Interpret the Majas document layout instead of discovering a working tree.',
  },
  ...fsDiscoveryOptions,
} as const satisfies OptionsSchema

function inventoryPipeline(
  mode: 'literal' | 'tree',
  options: { include?: string[]; exclude?: string[]; 'no-git'?: boolean }
): InputPipeline {
  const git = options['no-git'] ? 'off' : 'auto'
  let opened: { root: string; corpus: DiskCorpus } | undefined
  return {
    async parse(input) {
      if (typeof input !== 'string')
        throw new DiagnosticError([`filesystem ${mode} mode requires a directory path argument`])
      const root = resolve(input)
      const corpus = await openDiskCorpus(root, git)
      opened = { root, corpus }
      return {
        format: filesystemFormat(),
        root: inventory(corpus, {
          mode,
          root: portableRoot(root),
          include: options.include,
          exclude: options.exclude,
          git,
        }),
      }
    },
    claims: async path => (opened ? claimsNew(opened.root, opened.corpus, options, path) : false),
  }
}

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
      accepts: 'a filesystem path; by default discovers paths without reading file contents',
      options: fsInputOptions,
      create({ document, content, ...options }) {
        const supplied = Object.keys(options)
        if (options.mode !== undefined)
          throw new DiagnosticError([
            '--in-mode was removed: use --in-document --in-content for document, --in-content for literal, or neither flag for tree',
          ])
        const input = parseOptions({ document, content, ...options }, fsInputOptions)
        if (!document) {
          const incompatible = supplied.filter(key => !discoveryOptions.includes(key))
          if (incompatible.length)
            throw new DiagnosticError([`${incompatible.map(k => `--in-${k}`).join(', ')} requires --in-document`])
          return inventoryPipeline(content ? 'literal' : 'tree', input)
        }
        const discovery = supplied.filter(key => discoveryOptions.includes(key))
        if (discovery.length)
          throw new DiagnosticError([
            `${discovery.map(k => `--in-${k}`).join(', ')} only applies to discovery; omit --in-document`,
          ])
        const { 'content-file': contentFile, ...layoutOptions } = options
        const fsOptions = { ...layoutOptions, ...(contentFile !== undefined && { content: contentFile }) }
        const fsFormatter = new Filesystem.default(filesystemFormat(), filesystemOptions(fsOptions))
        const encoding = parseOptions(fsOptions, optionSchemas.fs).encoding
        return {
          async parse(input) {
            const title = decodeRawInput(input, encoding, (_, input) => input)
            return fsFormatter.parse({
              title,
              children: fstree.read(title, content ? encoding : undefined),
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
  {
    displayName: 'Composition',
    aliases: ['comp'],
    fileExtensions: [],
    input: {
      accepts: 'a YAML composition resolved against the files below its root, relative to the working directory',
      options: {},
      create(options) {
        parseOptions(options, {})
        let claims: InputPipeline['claims']
        return {
          async parse(input) {
            const name = typeof input === 'string' ? input : '<stdin>'
            const text = decodeText(typeof input === 'string' ? await readFile(input) : input)
            if (text === undefined) throw new DiagnosticError([`${name}: a composition must be valid UTF-8`])
            const loaded = Composition.loadComposition(text, name)
            const root = resolve(loaded.settings.root)
            const corpus = await openDiskCorpus(root, loaded.settings.git)
            const document = { format: compositionFormat(), root: Composition.resolveComposition(loaded, corpus) }
            if (loaded.data.style?.exhaustive) claims = path => claimsNew(root, corpus, loaded.settings, path)
            return document
          },
          claims: async path => (claims ? claims(path) : false),
        }
      },
    },
    output: {
      emits: 'a YAML composition describing a filesystem inventory (from -4 fs without --in-document)',
      options: {},
      create(options) {
        parseOptions(options, {})
        return {
          emit: async (output, location, trailingNewline = true) =>
            textEmit(location, Composition.emitComposition(output.root), trailingNewline),
        }
      },
    },
  },
  {
    displayName: 'Typst',
    aliases: ['typ'],
    fileExtensions: ['typ'],
    output: {
      emits: 'a standalone Typst program; majas never compiles it',
      options: typstOptions,
      create(options) {
        if (options.preamble !== undefined && options['preamble-file'] !== undefined)
          throw new DiagnosticError(['--out-preamble and --out-preamble-file are mutually exclusive'])
        const o = parseOptions(options, typstOptions)
        return {
          async emit(output, location, trailingNewline = true) {
            let preamble: string
            if (o['preamble-file'] === undefined) preamble = Typst.builtinPreamble(o.preamble)
            else {
              const text = await readFile(o['preamble-file']).then(decodeText, (error: unknown) => {
                throw new DiagnosticError([
                  `cannot read preamble '${o['preamble-file']}': ${error instanceof Error ? error.message : String(error)}`,
                ])
              })
              if (text === undefined) throw new DiagnosticError([`preamble '${o['preamble-file']}' is not valid UTF-8`])
              preamble = text
            }
            await textEmit(location, Typst.emitTypst(output.root, preamble), trailingNewline)
          },
        }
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
function compositionFormat(): Format {
  return formats[4]
}

/** Whether a new file at an absolute path would be eligible under a selection below a root. */
async function claimsNew(root: string, corpus: DiskCorpus, selection: Selection, path: string) {
  if (!isPathInside(path, root)) return false
  const selected = compileSelection(selection)
  const posixPath = relative(root, path).split(sep).join('/')
  return typeof selected === 'function' && selected(posixPath) && !(await corpus.ignoresNew(posixPath))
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
  const data = trailingNewline ? ensureTrailingNewline(output) : output
  if (location === undefined) stdout.write(data)
  else await writeFile(location, data)
}

function parseOptions<Schema extends OptionsSchema>(options: unknown, schema: Schema) {
  if (validate({ type: 'object', properties: schema, additionalProperties: false } as const, options)) {
    return options
  } else {
    throw new Error(`Invalid options: ${ajv.errorsText(ajv.errors)}: ${JSON.stringify(options)}`)
  }
}
