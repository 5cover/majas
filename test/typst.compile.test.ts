// Compiles generated programs with an installed Typst, separately from majas. Skipped when Typst is unavailable.
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type IRNode from '../src/core/IRNode.js'
import { builtinPreamble, emitTypst } from '../src/formats/Typst.js'
import { parseComposition, treeCorpus } from '../src/index.js'
import type { PublicationMetadata } from '../src/publication.js'

for (const key of Object.keys(process.env)) if (key.startsWith('GIT_')) Reflect.deleteProperty(process.env, key)

const typstAvailable = !spawnSync('typst', ['--version']).error
let dir: string
before(() => (dir = fs.realpathSync.native(fs.mkdtempSync(join(tmpdir(), 'majas-typst-')))))
after(() => fs.rmSync(dir, { recursive: true, force: true }))

const write = (name: string, program: string) => {
  const path = join(dir, name)
  fs.writeFileSync(path, program)
  return path
}
const compile = (path: string) =>
  spawnSync('typst', ['compile', path, path.replace(/\.typ$/, '.pdf')], { encoding: 'utf8' })
const query = (path: string, selector: string, field: string): unknown[] => {
  const result = spawnSync('typst', ['query', path, selector, '--field', field], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
  return JSON.parse(result.stdout) as unknown[]
}
const headings = (path: string) =>
  (query(path, 'heading.where(outlined: true)', 'body') as { text?: string }[]).map(body => body.text ?? '')
const listings = (path: string) => query(path, 'raw.where(block: true)', 'text') as string[]

type Node = IRNode<PublicationMetadata>
const file = (title: string, content: string | undefined, path = title): Node => ({
  title,
  ...(content !== undefined && { content }),
  metadata: { source: { kind: 'file', path } },
})

const hostile = [
  '#import "@preview/evil:1.0.0": *',
  '= Fake heading',
  '```typ',
  '#{panic("evaluated")}',
  '#panic("evaluated")',
  '// comment */ /* "quote" \\ backslash \\" escaped \\u{41}',
  '$x$ [bracket] {brace} <label> @ref *strong* _emph_',
  '\ttab-indented',
  '        eight spaces',
  'non-ASCII: été 中文 identifiant_é \u{1f600}',
  'x'.repeat(300),
].join('\n')

describe('compiled Typst publications', { skip: !typstAvailable && 'typst is not installed' }, () => {
  it('compiles a publication alone after the checkout is removed', () => {
    const checkout = join(dir, 'checkout')
    fs.cpSync(join(import.meta.dirname, 'fixtures', 'guestbook'), checkout, { recursive: true })
    const out = join(dir, 'isolated')
    fs.mkdirSync(out)
    for (const preamble of ['book', 'default']) {
      const result = spawnSync(
        process.execPath,
        [
          '--import',
          import.meta.resolve('tsx'),
          join(import.meta.dirname, '..', 'src', 'cli.ts'),
          'book.yaml',
          '-4',
          'comp',
          '-2',
          'typ',
          '--out-preamble',
          preamble,
          '-o',
          join(out, `${preamble}.typ`),
        ],
        { cwd: checkout, encoding: 'utf8' }
      )
      assert.equal(result.status, 0, result.stderr)
    }
    const models = fs.readFileSync(join(checkout, 'guestbook', 'accounts', 'models.py'), 'utf8')
    fs.rmSync(checkout, { recursive: true })
    for (const preamble of ['book', 'default']) {
      const path = join(out, `${preamble}.typ`)
      const result = compile(path)
      assert.equal(result.status, 0, result.stderr)
      assert.deepEqual(headings(path), [
        'README.md',
        'Application',
        'accounts',
        'Identity',
        'models.py',
        'tests',
        'test_models.py',
        'Access',
        'permissions.py',
        'tests',
        'test_permissions.py',
        'views.py',
        'messages',
        'models.py',
        'views.py',
        'settings.py',
        'manage.py',
      ])
      assert.equal(listings(path)[1], models.replace(/\r?\n$/, ''))
    }
  })

  for (const preamble of ['book', 'default'] as const)
    it(`prints arbitrary text literally with the ${preamble} preamble`, () => {
      const root: Node = {
        title: 'Literal #safety "edition"',
        metadata: {
          presentation: { lineNumbers: true, highlighting: true, showPath: true },
          document: { language: 'fr-CA' },
        },
        children: {
          ordered: true,
          items: [
            {
              ...file('evil.typ', hostile + '\n', 'dir/it"s [odd] #path.typ'),
              metadata: {
                source: { kind: 'file', path: 'dir/it"s [odd] #path.typ' },
                presentation: { lineNumbers: true, highlighting: true, showPath: true },
              },
            },
            file('no-final-newline.py', 'print(1)'),
            file('crlf.txt', 'one\r\ntwo\r\n'),
            file('whitespace.txt', '   \n\t\n'),
            file('empty.py', ''),
            file('unread.py', undefined),
            { title: '= #heading `title` $math$', content: 'Plain body text\nsecond line' },
          ],
        },
      }
      const path = write(`literal-${preamble}.typ`, emitTypst(root, builtinPreamble(preamble)))
      const result = compile(path)
      assert.equal(result.status, 0, result.stderr)
      assert.deepEqual(headings(path), [
        'evil.typ',
        'no-final-newline.py',
        'crlf.txt',
        'whitespace.txt',
        'empty.py',
        'unread.py',
        '= #heading `title` $math$',
      ])
      const texts = listings(path)
      assert.ok(texts.includes(hostile), 'hostile listing')
      assert.ok(texts.includes('print(1)'))
      assert.ok(texts.includes('one\r\ntwo') || texts.includes('one\ntwo'))
      assert.ok(texts.includes('   \n\t'))
      const inline = query(path, 'raw.where(block: false)', 'text') as string[]
      assert.ok(inline.includes('dir/it"s [odd] #path.typ'), 'source path caption')
      const emphasized = (query(path, 'emph', 'body') as { text?: string }[]).map(b => b.text)
      assert.deepEqual(emphasized, ['Empty file'])
    })

  it('limits the table of contents without removing deeper levels', () => {
    const deep = (depth: number): Node =>
      depth === 0
        ? file('leaf.py', 'x = 1\n')
        : { title: `level ${depth}`, children: { ordered: true, items: [deep(depth - 1)] } }
    const root: Node = {
      title: 'Deep',
      metadata: { navigation: { toc: true, tocDepth: 2 } },
      children: {
        ordered: true,
        items: [
          deep(40),
          {
            title: 'other',
            children: { ordered: true, items: [file('a.py', 'a\n', 'x/a.py'), file('a.py', 'b\n', 'y/a.py')] },
          },
        ],
      },
    }
    for (const preamble of ['book', 'default'] as const) {
      const path = write(`deep-${preamble}.typ`, emitTypst(root, builtinPreamble(preamble)))
      const result = compile(path)
      assert.equal(result.status, 0, result.stderr)
      assert.equal(headings(path).length, 44)
      assert.equal(Math.max(...(query(path, 'heading', 'level') as number[])), 41)
      const entries = query(path, 'outline.entry', 'level') as number[]
      assert.deepEqual(entries, [1, 2, 1, 2, 2])
    }
  })

  for (const preamble of ['book', 'default'] as const)
    it(`renders statistics and a file index with the ${preamble} preamble`, () => {
      const tree = new Map<string, string | Map<string, string>>([
        ['a.py', 'a = 1\n'],
        ['d', new Map([['b.py', 'b = 2\n']])],
      ])
      const document = parseComposition(
        `style: { duplicates: true, hierarchy: unrestricted }\npresentation: { statistics: true }\nnavigation: { fileIndex: true }\ncontents:\n  Chapter:\n    '': { path: null }\n    a.py:\n    d:\n      b.py:\n  Again:\n    '': { path: a.py }\n`,
        () => treeCorpus(tree)
      )
      const path = write(`index-${preamble}.typ`, emitTypst(document.root, builtinPreamble(preamble)))
      const result = compile(path)
      assert.equal(result.status, 0, result.stderr)
      assert.deepEqual(query(path, '<majas-occurrence>', 'value'), [0, 1, 2])
      assert.deepEqual(headings(path), ['Chapter', 'a.py', 'd', 'b.py', 'Again', 'File index'])
    })

  it('uses a complete custom preamble that no longer exists on disk', () => {
    const preamble = builtinPreamble('default').replace('emph(majas-messages.emptyFile)', 'emph[Nothing here]')
    const root: Node = { children: { ordered: true, items: [file('empty.txt', '')] } }
    const path = write('custom.typ', emitTypst(root, preamble))
    const result = compile(path)
    assert.equal(result.status, 0, result.stderr)
    assert.deepEqual(
      (query(path, 'emph', 'body') as { text?: string }[]).map(b => b.text),
      ['Nothing here']
    )
  })

  it('rejects a preamble missing a required definition when compiling', () => {
    const preamble = builtinPreamble('default').replace(/#let render-empty-file[^\n]*\n/, '')
    const path = write(
      'incomplete.typ',
      emitTypst({ children: { ordered: true, items: [file('a.py', 'a\n')] } }, preamble)
    )
    const result = compile(path)
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /unknown variable: render-empty-file/)
  })
})
