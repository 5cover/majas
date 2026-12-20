#!/usr/bin/env node
import { program as baseProgram } from '@commander-js/extra-typings'
import { resolve } from 'path'
import pkg from '../package.json' with { type: 'json' }
import DiagnosticError from './core/DiagnosticError.js'
import type { Format, OptionsSchema } from './core/Format.js'
import formats from './core/formats.js'
import { buffer } from 'stream/consumers'
import { findFormat, inferFormat, map, optionKinds, preprocessOptionsArgs } from './util/misc.js'

const formatOptions = preprocessOptionsArgs(process.argv.slice(2), optionKinds(formats))
const program = baseProgram
  .name('majas')
  .description('Markdown And JSON Are Similar - format-agnostic structured data converter')
  .version(pkg.version)
  .option('-4, --from <format>', 'Source format. If absent, Majas infers the source format.')
  .option(
    '-2, --to <format>',
    'Target format. If absent, Majas simply outputs the resolved input format and no conversion is performed.'
  )
  .option('-o, --out <file>', 'Output file')
  .option('-n, --no-newline', 'Do not add a trailing newline to output')
  .option('-i, --infer', 'Infer input format from file extension; treat `--from` as a fallback on ambiguous input')
  .option('--check', 'Validate the input without converting it. Prints nothing on success.')
  .option('--help [format]', 'Get general help or help for a specific format')
  .helpOption(false)
  .argument('[FILE]')
  .parse(formatOptions.args, { from: 'user' })

const o = program.opts()

if (o.help !== undefined) {
  program.addHelpText(
    'after',
    `  -i<option>, --in-<option>   Pass an option to the input format
  -o<option>, --out-<option>  Pass an option to the output format\n` +
      (typeof o.help === 'string'
        ? (map(formatHelp, findFormat(o.help)) ?? `\n${invalidFormatMsg(o.help)}\n${formatsHelp()}`)
        : formatsHelp())
  )
  program.help()
}

const sourceFormat = ((): Format => {
  if (o.infer || o.from === undefined) {
    let inferred = map(inferFormat, program.args[0])
    if (!inferred && o.from !== undefined) {
      console.log('fallback to --from')
      inferred = findFormat(o.from)
    }
    return (
      inferred ??
      program.error(
        o.from === undefined
          ? 'missing --from option'
          : 'could not infer input format' + (program.args[0] ? ` for ${program.args[0]}` : '')
      )
    )
  }
  return map(findFormat, o.from) ?? program.error(`invalid format: ${o.from}`)
})()

try {
  if (o.check) {
    if (o.to !== undefined || o.out !== undefined)
      program.error('--check validates the input only; it cannot be combined with --to or --out')
    await read(sourceFormat)
  } else if (o.to === undefined) {
    process.stdout.write(sourceFormat.displayName + (o.newline ? '\n' : ''))
  } else {
    const outFormat = findFormat(o.to) ?? program.error(invalidFormatMsg(o.to))
    const output = outFormat.output ?? program.error(`${outFormat.displayName} does not support output`)
    if (outFormat.displayName === 'Filesystem' && formatOptions.output.newline !== undefined) {
      program.error('Filesystem output always adds a trailing newline by default; use -n to suppress it')
    }
    const emitter = output.create(formatOptions.output)
    const { pipeline, document } = await read(sourceFormat)
    if (o.out !== undefined && (await pipeline.claims?.(resolve(o.out))))
      console.error([
        'warning:',
        `output '${o.out}' would become part of the input it was generated from:`,
        'write it outside the selected tree or exclude it with a discovery pattern.',
      ])
    await emitter.emit(document, o.out, o.newline)
  }
} catch (error) {
  if (!(error instanceof DiagnosticError)) throw error
  process.stderr.write(error.message + '\n')
  process.exitCode = 1
}

async function read(format: Format) {
  const input =
    format.input ?? program.error(`${format.displayName} does not support input; it can only be used with --to`)
  const pipeline = input.create(formatOptions.input)
  const document = await pipeline.parse(input.ignoresInput ? '' : (program.args[0] ?? (await buffer(process.stdin))))
  return { pipeline, document }
}

function formatsHelp() {
  return (
    `\nFormats:
  ${formats.map(f => `${[f.displayName, ...f.aliases].join(', ')} (${directions(f)})`).join('\n  ')}

Note: format names are case-insensitive.\n` +
    `\nRound-tripping: use matching filesystem input and output options. The default order checks lexicographic order; use order=nums to preserve other orders. order=ignore and lossy naming, header, or relative-heading options may not round-trip.\n`
  )
}

function directions(format: Format) {
  return format.input && format.output ? 'input, output' : format.input ? 'input only' : 'output only'
}

function optionsHelp(schema: OptionsSchema) {
  const optEntries = Object.entries(schema)
  const maxLength = Math.max(0, ...optEntries.map(([k]) => k.length))
  const options = optEntries.map(([option, schema]) => {
    const desc =
      typeof schema === 'object' &&
      schema.description +
        (schema.type === 'array' ? ' (repeatable)' : '') +
        (schema.default ? ` (default value: ${String(schema.default)})` : '')
    return desc ? `${option.padEnd(maxLength)}  ${desc}` : option
  })
  return options.length ? options.join('\n  ') : '(no options)'
}

function formatHelp(format: Format) {
  return (
    `\nHelp for format ${o.help}:
  ${[format.displayName, ...format.aliases].join(', ')}
  Accepts: ${format.input?.accepts ?? 'nothing (input is not supported)'}
  Emits: ${format.output?.emits ?? 'nothing (output is not supported)'}
` +
    (format.input ? `\n${o.help} input options (--in-<option>):\n  ${optionsHelp(format.input.options)}\n` : '') +
    (format.output ? `\n${o.help} output options (--out-<option>):\n  ${optionsHelp(format.output.options)}\n` : '')
  )
}

function invalidFormatMsg(format: string) {
  return `invalid format: ${format}`
}
