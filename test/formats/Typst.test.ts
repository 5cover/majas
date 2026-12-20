import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import DiagnosticError from '../../src/core/DiagnosticError.js'
import type IRNode from '../../src/core/IRNode.js'
import { treeCorpus } from '../../src/corpus.js'
import { builtinPreamble, emitTypst } from '../../src/formats/Typst.js'
import { emitIR, parseComposition, parseIR, parseMarkdown } from '../../src/index.js'
import templates from '../../src/templates.generated.js'
import { readTemplates } from '../../scripts/embed-templates.js'

/** Extracts the embedded document data from a generated program. */
export function embedded(program: string): unknown {
  const match = /^#let _majas-document = json\(bytes\("((?:[^"\\]|\\.)*)"\)\)$/m.exec(program)
  assert.ok(match, 'embedded document')
  return JSON.parse(match[1].replace(/\\(.)/g, '$1'))
}

const hostile = [
  '#import "@preview/evil:1.0.0": *',
  '= Fake heading',
  '```typ',
  '#{panic("evaluated")}',
  '// comment */ /* "quote" \\ backslash \\" escaped',
  '$x$ [bracket] {brace} <label> @ref',
  '\ttab\u0000nul\u001fcontrol\u2028separator',
  'non-ASCII: \u00e9t\u00e9 \u4e2d\u6587 \u{1f600}',
  '',
].join('\n')

describe('Typst output', () => {
  it('embeds the document as data and the preamble literally', () => {
    const root: IRNode = {
      title: '"Quoted" #title',
      metadata: { 'x-unknown': { nested: [1, null, { 'odd key': true }] } },
      children: {
        ordered: true,
        items: [
          { title: 'a.typ', content: hostile, metadata: { source: { kind: 'file', path: 'it"s/a.typ' } } },
          { title: 'empty', content: '', metadata: { source: { kind: 'file', path: 'empty' } } },
          { title: 'unread', metadata: { source: { kind: 'file', path: 'unread' } } },
          { content: 'untitled body' },
        ],
      },
    }
    const program = emitTypst(root, '#let custom = 1 // preamble\r\n')
    assert.deepEqual(embedded(program), {
      title: '"Quoted" #title',
      metadata: { 'x-unknown': { nested: [1, null, { 'odd key': true }] } },
      children: {
        ordered: true,
        items: [
          {
            title: 'a.typ',
            content: hostile,
            metadata: { source: { kind: 'file', path: 'it"s/a.typ' } },
            children: { ordered: true, items: [] },
          },
          {
            title: 'empty',
            content: '',
            metadata: { source: { kind: 'file', path: 'empty' } },
            children: { ordered: true, items: [] },
          },
          {
            title: 'unread',
            metadata: { source: { kind: 'file', path: 'unread' } },
            children: { ordered: true, items: [] },
          },
          { content: 'untitled body', children: { ordered: true, items: [] } },
        ],
      },
    })
    assert.ok(program.includes('// ---- preamble ----\n#let custom = 1 // preamble\r\n\n// ---- majas traversal ----'))
    const dataLine = program.split('\n').filter(line => line.includes('evil'))
    assert.equal(dataLine.length, 1)
    assert.match(dataLine[0], /^#let _majas-document = json\(bytes\("/)
  })

  it('is deterministic and agrees with a replay through IR JSON', () => {
    const doc = parseComposition(
      'title: T\npresentation: { lineNumbers: true }\ncontents:\n  a.py:\n  d:\n    b.txt:\n',
      () =>
        treeCorpus(
          new Map<string, string | Map<string, string>>([
            ['a.py', 'x\n'],
            ['d', new Map([['b.txt', '']])],
          ])
        )
    )
    const direct = emitTypst(doc.root, builtinPreamble('book'))
    assert.equal(emitTypst(doc.root, builtinPreamble('book')), direct)
    assert.equal(emitTypst(parseIR(emitIR(doc)).root, builtinPreamble('book')), direct)
  })

  it('renders metadata-free documents', () => {
    const program = emitTypst(parseMarkdown('Intro\n\n# A\n\nText\n\n## B').root, builtinPreamble('default'))
    assert.deepEqual(embedded(program), {
      content: 'Intro',
      children: {
        ordered: true,
        items: [
          {
            title: 'A',
            content: 'Text',
            children: { ordered: true, items: [{ title: 'B', children: { ordered: true, items: [] } }] },
          },
        ],
      },
    })
  })

  it('passes the parts of the document language that Typst accepts', () => {
    const binding = (language?: string) =>
      /^#let majas-text-language = (.*)$/m.exec(
        emitTypst(language === undefined ? {} : { metadata: { document: { language } } }, '')
      )?.[1]
    assert.equal(binding(), '(:)')
    assert.equal(binding('fr-CA'), '(lang: "fr", region: "CA",)')
    assert.equal(binding('EN-us'), '(lang: "en", region: "US",)')
    assert.equal(binding('es-419'), '(lang: "es",)')
    assert.equal(binding('english'), '(:)')
    assert.throws(() => binding('en_US'), /document\.language 'en_US' is not a valid language tag/)
  })

  it('validates metadata before embedding it', () => {
    assert.throws(
      () => emitTypst({ children: { ordered: true, items: [{ metadata: { a: NaN } }] } }, ''),
      /node \/0: metadata\.a: NaN is not a finite number/
    )
    assert.throws(
      () => emitTypst({ metadata: { navigation: { tocDepth: 0 } } }, ''),
      /node \/: metadata\.navigation\.tocDepth must be >= 1/
    )
    assert.throws(() => emitTypst({ content: 'lone \ud800' }, ''), DiagnosticError)
  })

  it('embeds up-to-date template sources', () => {
    assert.deepEqual(templates, readTemplates())
  })
})

describe('Typst CLI', () => {
  const fixture = join(import.meta.dirname, '..', 'fixtures', 'guestbook')
  const cli = (args: string[], input?: string, cwd = fixture) =>
    spawnSync(
      process.execPath,
      ['--import', import.meta.resolve('tsx'), join(import.meta.dirname, '..', '..', 'src', 'cli.ts'), ...args],
      {
        cwd,
        input,
        encoding: 'utf8',
      }
    )

  it('is output only, and fails before reading input', () => {
    const read = cli(['-4', 'typ', '-2', 'ir'], '#let x = 1')
    assert.equal(read.status, 1)
    assert.match(read.stderr, /Typst does not support input; it can only be used with --to/)
    assert.match(cli(['book.typ', '-2', 'ir']).stderr, /Typst does not support input/)
    assert.equal(cli(['book.typ']).stdout, 'Typst\n')
    assert.match(cli(['--help', 'typ']).stdout, /Accepts: nothing \(input is not supported\)/)
    assert.match(cli(['--help']).stdout, /Typst, typ \(output only\)/)
  })

  it('selects built-in and custom preambles', () => {
    const book = cli(['book.yaml', '-4', 'comp', '-2', 'typ', '--out-preamble', 'book'])
    assert.equal(book.status, 0, book.stderr)
    assert.ok(book.stdout.includes(builtinPreamble('book')))
    const implicit = cli(['book.yaml', '-4', 'comp', '-2', 'typ'])
    assert.ok(implicit.stdout.includes(builtinPreamble('default')))
    const custom = cli(['book.yaml', '-4', 'comp', '-2', 'typ', '--out-preamble-file', 'README.md'])
    assert.equal(custom.status, 0, custom.stderr)
    assert.ok(custom.stdout.includes(readFileSync(join(fixture, 'README.md'), 'utf8')))
    assert.match(cli(['book.yaml', '-4', 'comp', '-2', 'typ', '--out-preamble', 'fancy']).stderr, /Invalid options/)
    assert.match(
      cli(['book.yaml', '-4', 'comp', '-2', 'typ', '--out-preamble', 'book', '--out-preamble-file', 'x.typ']).stderr,
      /mutually exclusive/
    )
    assert.match(
      cli(['book.yaml', '-4', 'comp', '-2', 'typ', '--out-preamble-file', 'missing.typ']).stderr,
      /cannot read preamble 'missing\.typ'/
    )
  })
})
