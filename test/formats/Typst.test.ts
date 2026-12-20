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
            derived: { language: 'typ' },
          },
          {
            title: 'empty',
            content: '',
            metadata: { source: { kind: 'file', path: 'empty' } },
          },
          {
            title: 'unread',
            metadata: { source: { kind: 'file', path: 'unread' } },
          },
          { content: 'untitled body' },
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

  it('embeds metadata without what only majas uses', () => {
    const root: IRNode = {
      metadata: { inventory: { root: '.', git: 'auto' } },
      children: {
        ordered: false,
        items: [
          {
            title: 'a.s',
            content: 'nop\n',
            metadata: {
              source: { kind: 'file', path: 'a.s' },
              content: { language: 'asm', format: 'source' },
              'x-review': { status: 'open' },
            },
          },
          {
            title: 'b.s',
            content: '',
            metadata: { source: { kind: 'file', path: 'b.s' }, content: { language: 'asm' } },
          },
          { title: 'empty', metadata: {} },
        ],
      },
    }
    assert.deepEqual(embedded(emitTypst(root, '')), {
      children: {
        ordered: false,
        items: [
          {
            title: 'a.s',
            content: 'nop\n',
            metadata: {
              source: { kind: 'file', path: 'a.s' },
              content: { format: 'source' },
              'x-review': { status: 'open' },
            },
            derived: { language: 'asm' },
          },
          {
            title: 'b.s',
            content: '',
            metadata: { source: { kind: 'file', path: 'b.s' } },
            derived: { language: 'asm' },
          },
          { title: 'empty', metadata: {} },
        ],
      },
    })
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
            children: { ordered: true, items: [{ title: 'B' }] },
          },
        ],
      },
    })
  })

  describe('derived data', () => {
    interface ViewNode {
      title?: string
      derived?: Record<string, unknown>
      children?: { items: ViewNode[] }
    }
    const files = () =>
      new Map<string, string | Map<string, string>>([
        ['a.py', 'x\ny\n'],
        ['d', new Map([['\u00e9.txt', '\u00e9']])],
        ['z.txt', ''],
      ])
    const publish = (yaml: string, tree = files()) =>
      embedded(emitTypst(parseComposition(yaml, () => treeCorpus(tree)).root, '')) as ViewNode
    const find = (node: ViewNode, title: string): ViewNode =>
      node.title === title ? node : (node.children?.items ?? []).map(child => find(child, title)).find(Boolean)!

    const edition = `style: { duplicates: true, hierarchy: unrestricted }
presentation: { statistics: true }
navigation: { fileIndex: true }
contents:
  a.py:
  d:
    \u00e9.txt:
  Group:
    '': { path: null }
    Again:
      '': { path: a.py }
    z.txt:
`

    it('summarizes every level with children, counting each occurrence', () => {
      const root = publish(edition)
      assert.equal(root.derived?.statistics, undefined)
      assert.deepEqual(find(root, 'd').derived?.statistics, { files: '1 file', lines: '1 line', size: '2 B' })
      assert.deepEqual(find(root, 'Group').derived?.statistics, { files: '2 files', lines: '2 lines', size: '4 B' })
      assert.equal(find(root, 'a.py').derived?.statistics, undefined)
    })

    it('counts lines by line feed, with an unterminated last line', () => {
      const lines = (text: string) => {
        const root = publish(
          'presentation: { statistics: true }\ncontents:\n  d:\n    f.txt:\n',
          new Map([['d', new Map([['f.txt', text]])]])
        )
        return (find(root, 'd').derived?.statistics as { lines: string }).lines
      }
      assert.deepEqual(['', 'a', 'a\n', '\n', 'a\r\nb', 'a\n\nb\n'].map(lines), [
        '0 lines',
        '1 line',
        '1 line',
        '1 line',
        '2 lines',
        '3 lines',
      ])
    })

    it('formats numbers for the document language, never the host', () => {
      const big = new Map([['d', new Map([['f.txt', '\n'.repeat(2416)]])]])
      const statistics = (header: string) =>
        find(publish(`${header}presentation: { statistics: true }\ncontents:\n  d:\n    f.txt:\n`, big), 'd').derived
          ?.statistics
      assert.deepEqual(statistics(''), { files: '1 file', lines: '2,416 lines', size: '2.36 KiB' })
      assert.deepEqual(statistics('language: fr\n'), { files: '1 file', lines: '2\u202f416 lines', size: '2,36 KiB' })
    })

    it('uses the translations of the composition with the plural rules of its language', () => {
      const french = `language: fr
messages:
  files: '{count, plural, one {# fichier} other {# fichiers}}'
  lines: '{count, plural, one {# ligne} other {# lignes}}'
  fileIndex: Index des fichiers
  emptyFile: Fichier vide
  untitled: Sans titre
presentation: { statistics: true }
contents:
  d:
    f.txt:
`
      const publishFrench = (text: string) =>
        emitTypst(parseComposition(french, () => treeCorpus(new Map([['d', new Map([['f.txt', text]])]]))).root, '')
      const statistics = (text: string) => find(embedded(publishFrench(text)) as ViewNode, 'd').derived?.statistics
      assert.deepEqual(statistics('\n'.repeat(2416)), {
        files: '1 fichier',
        lines: '2\u202f416 lignes',
        size: '2,36 KiB',
      })
      assert.deepEqual(statistics(''), { files: '1 fichier', lines: '0 ligne', size: '0 B' })
      const program = publishFrench('')
      const binding = /^#let majas-messages = json\(bytes\("(.*)"\)\)$/m.exec(program)?.[1]
      assert.deepEqual(JSON.parse(binding!.replace(/\\(.)/g, '$1')), {
        fileIndex: 'Index des fichiers',
        emptyFile: 'Fichier vide',
        untitled: 'Sans titre',
      })
      assert.equal(program.includes('{count, plural'), false)
    })

    it('omits lines and size when some file content is unknown', () => {
      const root: IRNode = {
        children: {
          ordered: true,
          items: [
            {
              title: 'tree',
              metadata: { presentation: { statistics: true }, source: { kind: 'directory', path: 'tree' } },
              children: {
                ordered: true,
                items: [{ title: 'a', metadata: { source: { kind: 'file', path: 'tree/a' } } }],
              },
            },
          ],
        },
      }
      const view = embedded(emitTypst(root, '')) as ViewNode
      assert.deepEqual(find(view, 'tree').derived?.statistics, { files: '1 file' })
    })

    it('indexes published files as their sorted directory tree', () => {
      const root = publish(edition)
      assert.deepEqual(root.derived?.fileIndex, [
        { name: 'a.py', kind: 'file', depth: 0, occurrences: [0, 2] },
        { name: 'd', kind: 'directory', depth: 0 },
        { name: '\u00e9.txt', kind: 'file', depth: 1, occurrences: [1] },
        { name: 'z.txt', kind: 'file', depth: 0, occurrences: [3] },
      ])
      assert.deepEqual(
        ['a.py', '\u00e9.txt', 'Again', 'z.txt'].map(title => find(root, title).derived?.occurrence),
        [0, 1, 2, 3]
      )
      assert.equal(find(root, 'Group').derived?.occurrence, undefined)
    })

    it('reconstructs intermediate directories without editorial levels', () => {
      const tree = new Map([['a', new Map([['b', new Map([['c.py', '']])]])]])
      const root = publish(
        "style: { hierarchy: unrestricted }\nnavigation: { fileIndex: true }\ncontents:\n  Chapter:\n    '': { path: a/b/c.py }\n",
        tree as never
      )
      assert.deepEqual(
        (root.derived?.fileIndex as { name: string; kind: string; depth: number }[]).map(
          e => `${e.depth} ${e.kind} ${e.name}`
        ),
        ['0 directory a', '1 directory b', '2 file c.py']
      )
    })

    it('derives only languages unless statistics or an index are requested', () => {
      const root = publish('contents:\n  a.py:\n  d:\n    \u00e9.txt:\n')
      assert.deepEqual(find(root, 'a.py').derived, { language: 'py' })
      assert.deepEqual(find(root, '\u00e9.txt').derived, { language: 'txt' })
      assert.equal(find(root, 'd').derived, undefined)
      assert.equal(root.derived, undefined)
    })

    it('derives the language from an explicit hint, else the file extension', () => {
      const tree = new Map([
        ['boot.s', ''],
        ['.env', ''],
        ['Makefile', ''],
        ['a.tar.gz', ''],
      ])
      const root = publish(
        "contents:\n  boot.s:\n    '': { content: { language: asm } }\n  .env:\n  Makefile:\n  a.tar.gz:\n",
        tree
      )
      assert.deepEqual(
        ['boot.s', '.env', 'Makefile', 'a.tar.gz'].map(title => find(root, title).derived?.language),
        ['asm', undefined, undefined, 'gz']
      )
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
