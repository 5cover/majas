import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import DiagnosticError from '../../src/core/DiagnosticError.js'
import type IRNode from '../../src/core/IRNode.js'
import { treeCorpus, type Corpus } from '../../src/corpus.js'
import { inventory } from '../../src/discovery.js'
import { emitComposition, loadComposition, resolveComposition } from '../../src/formats/Composition.js'
import type { FSTree } from '../../src/fstree.js'
import type { PublicationMetadata } from '../../src/publication.js'

type Node = IRNode<PublicationMetadata>

const tree = (entries: Record<string, unknown>): FSTree =>
  new Map(
    Object.entries(entries).map(([name, value]) => [
      name,
      typeof value === 'string' ? value : tree(value as Record<string, unknown>),
    ])
  )

const guestbook = () =>
  tree({
    'README.md': '# Guestbook\n',
    'manage.py': 'main()\n',
    guestbook: {
      'settings.py': 'DEBUG = True\n',
      accounts: {
        'models.py': 'class Account: ...\n',
        'permissions.py': 'def can_post(): ...\n',
        'views.py': '',
        migrations: { '0001_initial.py': '' },
        tests: { 'test_models.py': 'models\n', 'test_permissions.py': 'permissions\n' },
      },
      messages: { 'models.py': 'class Message: ...\n', 'views.py': 'views\n' },
    },
  })

const book = readFileSync(join(import.meta.dirname, '..', 'fixtures', 'guestbook', 'book.yaml'), 'utf8')

const resolve = (yaml: string, files: FSTree | Corpus = guestbook()) =>
  resolveComposition(loadComposition(yaml, 'book.yaml'), files instanceof Map ? treeCorpus(files) : (files as Corpus))

const diagnostics = (run: () => unknown): readonly string[] => {
  try {
    run()
  } catch (error) {
    if (error instanceof DiagnosticError) return error.diagnostics
    throw error
  }
  assert.fail('expected diagnostics')
}

/** Lists levels in reading order as `depth title [path]`. */
const outline = (node: Node, depth = 0): string[] => [
  ...(depth ? [`${depth} ${node.title}${node.metadata?.source ? ` [${node.metadata.source.path}]` : ''}`] : []),
  ...(node.children?.items.flatMap(child => outline(child, depth + 1)) ?? []),
]

const files = (node: Node): string[] => [
  ...(node.metadata?.source?.kind === 'file' ? [node.metadata.source.path] : []),
  ...(node.children?.items.flatMap(files) ?? []),
]

describe('composition input', () => {
  it('resolves the worked edition in authored order', () => {
    const root = resolve(book)
    assert.equal(root.title, 'Guestbook')
    assert.deepEqual(root.metadata, {
      document: { authors: ['Guestbook maintainers'] },
      navigation: { toc: true, tocDepth: 3 },
      presentation: { lineNumbers: true, highlighting: true },
    })
    assert.deepEqual(outline(root), [
      '1 README.md [README.md]',
      '1 Application [guestbook]',
      '2 accounts [guestbook/accounts]',
      '3 Identity',
      '4 models.py [guestbook/accounts/models.py]',
      '4 tests [guestbook/accounts/tests]',
      '5 test_models.py [guestbook/accounts/tests/test_models.py]',
      '3 Access',
      '4 permissions.py [guestbook/accounts/permissions.py]',
      '4 tests [guestbook/accounts/tests]',
      '5 test_permissions.py [guestbook/accounts/tests/test_permissions.py]',
      '3 views.py [guestbook/accounts/views.py]',
      '2 messages [guestbook/messages]',
      '3 models.py [guestbook/messages/models.py]',
      '3 views.py [guestbook/messages/views.py]',
      '2 settings.py [guestbook/settings.py]',
      '1 manage.py [manage.py]',
    ])
    const models = root.children!.items[1].children!.items[0].children!.items[0].children!.items[0]
    assert.equal(models.content, 'class Account: ...\n')
    assert.equal(
      root.children!.items.every(n => n.children?.ordered ?? true),
      true
    )
  })

  it('names a new eligible file and leaves its placement to the editor', () => {
    const files = guestbook()
    const app = (files as Map<string, FSTree>).get('guestbook') as Map<string, FSTree>
    ;(app.get('accounts') as Map<string, FSTree>).set('recovery.py', 'def recover(): ...\n')
    assert.deepEqual(
      diagnostics(() => resolve(book, files)),
      [
        "book.yaml: incomplete composition\n  Missing eligible path 'guestbook/accounts/recovery.py'\n  Add an occurrence or change the coverage filters.",
      ]
    )
  })

  it('reports drift: deletions, renames and ignored files, but not content changes', () => {
    const corpus = treeCorpus(guestbook())
    const without = (hidden: string): Corpus => ({
      list: path => corpus.list(path).filter(e => (path === '.' ? e.name : `${path}/${e.name}`) !== hidden),
      read: path => corpus.read(path),
    })
    assert.match(
      diagnostics(() => resolve(book, without('guestbook/messages/views.py'))).join('\n'),
      /guestbook \/ messages \/ views\.py\n {2}path 'views\.py' resolves to 'guestbook\/messages\/views\.py'\n {2}'guestbook\/messages\/views\.py' does not exist/
    )
    const ignoring: Corpus = { ...corpus, ignored: path => path === 'manage.py' }
    assert.deepEqual(files(resolve(book.replace('  manage.py:\n', ''), ignoring)).length, 9)
    const changed = guestbook()
    ;(changed as Map<string, FSTree>).set('manage.py', 'changed()\n')
    assert.deepEqual(files(resolve(book, changed)), files(resolve(book)))
  })

  it('allows explicit extras outside the coverage filters', () => {
    const root = resolve(book)
    assert.equal(files(root)[0], 'README.md')
  })

  it('accepts an empty exhaustive selection only when nothing is eligible', () => {
    assert.deepEqual(resolve('style: { exhaustive: true }\ninclude: []\ncontents: {}\n').children, {
      ordered: true,
      items: [],
    })
    assert.match(diagnostics(() => resolve('style: { exhaustive: true }\ncontents: {}\n'))[0], /incomplete composition/)
  })

  it('keeps the spelling and order of quoted keys', () => {
    const corpus = tree({ '10': '', '2': '', true: '', null: '', '~': '' })
    const root = resolve(`contents:\n  '10':\n  '2':\n  'true':\n  'null':\n  '~':\n`, corpus)
    assert.deepEqual(
      root.children!.items.map(n => n.title),
      ['10', '2', 'true', 'null', '~']
    )
  })

  it('ignores the position of the metadata entry among children', () => {
    const first = resolve(
      `contents:\n  guestbook:\n    '': { title: App }\n    settings.py:\n    manage.py:\n      '': { path: ../manage.py }\nstyle: { hierarchy: unrestricted }\n`
    )
    const last = resolve(
      `contents:\n  guestbook:\n    settings.py:\n    manage.py:\n      '': { path: ../manage.py }\n    '': { title: App }\nstyle: { hierarchy: unrestricted }\n`
    )
    assert.deepEqual(outline(first), outline(last))
    assert.deepEqual(outline(first), [
      '1 App [guestbook]',
      '2 settings.py [guestbook/settings.py]',
      '2 manage.py [manage.py]',
    ])
  })

  it('rejects YAML outside the profile with positions', () => {
    assert.deepEqual(
      diagnostics(() => resolve('contents:\n  a.py:\n  a.py:\n')),
      ["book.yaml:3:3: key 'a.py' repeats the key at book.yaml:2:3; sibling keys must be unique"]
    )
    assert.match(
      diagnostics(() => resolve('contents:\n  10:\n'))[0],
      /^book\.yaml:2:3: keys must be strings; quote '10'/
    )
    assert.match(diagnostics(() => resolve('contents:\n  null:\n'))[0], /keys must be strings; quote 'null'/)
    assert.match(diagnostics(() => resolve('x: &a 1\ncontents: {}\n')).join('\n'), /anchors are not supported/)
    assert.match(diagnostics(() => resolve('contents:\n  a: *b\n')).join('\n'), /alias|Unresolved/i)
    assert.match(diagnostics(() => resolve('contents: !!map {}\n')).join('\n'), /tags are not supported/)
    assert.match(diagnostics(() => resolve('contents: {}\n---\ncontents: {}\n')).join('\n'), /multiple documents/i)
    assert.deepEqual(
      diagnostics(() => resolve('- a\n')),
      ["book.yaml: a composition is a mapping with a 'contents' field"]
    )
  })

  it('validates fields against the schema with positions', () => {
    assert.deepEqual(
      diagnostics(() => resolve('contents: {}\nstyle:\n  exhaustiv: true\n')),
      ['book.yaml:3:3: style.exhaustiv is not a recognized field']
    )
    assert.deepEqual(
      diagnostics(() => resolve('title: Guestbook\n')),
      ["book.yaml:1:1: composition must have required property 'contents'"]
    )
    assert.deepEqual(
      diagnostics(() => resolve("contents:\n  a.py:\n    '': { path: 3 }\n")),
      ["book.yaml:3:17: contents.a.py.''.path must be string,null"]
    )
    assert.deepEqual(
      diagnostics(() => resolve('contents:\n  a.py: body\n')),
      ['book.yaml:2:9: contents.a.py must be null,object']
    )
    assert.match(diagnostics(() => resolve("contents:\n  '': {}\n"))[0], /must NOT have fewer than 1 characters/)
  })

  it('diagnoses structural errors', () => {
    const cases: [string, RegExp][] = [
      ['contents:\n  guestbook:\n', /guestbook\n {2}path 'guestbook'\n {2}a directory level needs at least one child/],
      ["contents:\n  guestbook:\n    '': { title: App }\n", /a directory level needs at least one child/],
      ['contents:\n  manage.py:\n    x.py:\n', /a file cannot have child levels/],
      ['contents:\n  missing.py:\n', /path 'missing\.py'\n {2}'missing\.py' does not exist/],
      ["contents:\n  Group:\n    '': { path: null }\n", /an editorial level \(path: null\) needs at least one child/],
      [
        "contents:\n  guestbook:\n    '': { content: { language: python } }\n    settings.py:\n",
        /content hints apply to files only/,
      ],
      ['contents:\n  README.MD:\n', /'README\.MD' does not exist \(names are matched exactly\)/],
    ]
    for (const [yaml, message] of cases) assert.match(diagnostics(() => resolve(yaml)).join('\n'), message, yaml)
  })

  it('validates translated messages against the language, with their positions', () => {
    const yaml = (messages: string) => `language: fr\nmessages:\n${messages}contents: {}\n`
    assert.deepEqual(
      diagnostics(() => resolve(yaml("  files: '{count, plural, one {# fichier}}'\n"))),
      ["book.yaml:3:10: message 'files' cannot be formatted: MISSING_OTHER_CLAUSE"]
    )
    assert.match(
      diagnostics(() => resolve(yaml("  emptyFile: 'Fichier {count, plural, one {vide} other {vides}}'\n")))[0],
      /^book\.yaml:3:14: message 'emptyFile' cannot be formatted: .*"count" was not provided/
    )
    assert.deepEqual(
      diagnostics(() => resolve(yaml('  heading: Titre\n'))),
      ['book.yaml:3:3: messages.heading is not a recognized field']
    )
    assert.deepEqual(resolve(yaml('  fileIndex: Index des fichiers\n')).metadata, {
      document: { language: 'fr', messages: { fileIndex: 'Index des fichiers' } },
    })
  })

  it('rejects an invalid language tag with its position', () => {
    assert.deepEqual(
      diagnostics(() => resolve('language: en_US\ncontents: {}\n')),
      ["book.yaml:1:11: language 'en_US' is not a valid language tag"]
    )
    assert.deepEqual(resolve('language: fr-CA\ncontents: {}\n').metadata, { document: { language: 'fr-CA' } })
  })

  it('rejects absolute, escaping and non-portable paths', () => {
    const cases: [string, RegExp][] = [
      ["contents:\n  a:\n    '': { path: /etc/passwd }\n", /paths must be relative/],
      ["contents:\n  a:\n    '': { path: 'C:/x.py' }\n", /paths must be relative/],
      ["contents:\n  a:\n    '': { path: '//server/share/x' }\n", /paths must be relative/],
      ["contents:\n  a:\n    '': { path: 'guestbook\\\\settings.py' }\n", /backslashes are not allowed/],
      ["style: { hierarchy: unrestricted }\ncontents:\n  a:\n    '': { path: ../x.py }\n", /resolves outside the root/],
      ['root: /srv\ncontents: {}\n', /root paths must be relative/],
    ]
    for (const [yaml, message] of cases) assert.match(diagnostics(() => resolve(yaml)).join('\n'), message, yaml)
  })

  it('applies hierarchy policies to normalized paths, with editorial levels transparent', () => {
    const edition = (hierarchy: string, path: string) =>
      `style: { hierarchy: ${hierarchy} }\ncontents:\n  guestbook:\n    Group:\n      '': { path: null }\n      Entry:\n        '': { path: '${path}' }\n`
    const verdicts = (path: string) =>
      ['strict', 'descendants', 'unrestricted'].map(h => {
        try {
          resolve(edition(h, path))
          return 'ok'
        } catch (error) {
          if (error instanceof DiagnosticError) return 'rejected'
          throw error
        }
      })
    assert.deepEqual(verdicts('settings.py'), ['ok', 'ok', 'ok'])
    assert.deepEqual(verdicts('./accounts/../settings.py'), ['ok', 'ok', 'ok'])
    assert.deepEqual(verdicts('accounts/models.py'), ['rejected', 'ok', 'ok'])
    assert.deepEqual(verdicts('../manage.py'), ['rejected', 'rejected', 'ok'])
    assert.deepEqual(verdicts('../guestbook/messages/views.py'), ['rejected', 'ok', 'ok'])
  })

  it('explains a strict hierarchy violation like the specification example', () => {
    const yaml = (hierarchy: string) =>
      `style: { hierarchy: ${hierarchy}, duplicates: false }
contents:
  Foundations:
    '': { path: null }
    Account:
      '': { path: accounts/models.py, title: Account model }
  Authentication:
    '': { path: accounts }
    permissions.py:
    Test of access:
      '': { path: ../tests/test_access.py }
`
    const corpus = tree({
      accounts: { 'models.py': '', 'permissions.py': '' },
      tests: { 'test_access.py': '' },
    })
    assert.deepEqual(outline(resolve(yaml('unrestricted'), corpus)), [
      '1 Foundations',
      '2 Account model [accounts/models.py]',
      '1 Authentication [accounts]',
      '2 permissions.py [accounts/permissions.py]',
      '2 Test of access [tests/test_access.py]',
    ])
    assert.deepEqual(
      diagnostics(() => resolve(yaml('strict'), corpus)),
      [
        "book.yaml:5:5: Foundations / Account\n  path 'accounts/models.py'\n  strict hierarchy requires an immediate child of '.'",
        "book.yaml:10:5: Authentication / Test of access\n  path '../tests/test_access.py' resolves to 'tests/test_access.py'\n  strict hierarchy requires an immediate child of 'accounts'",
      ]
    )
  })

  it('collides repeated normalized paths and allows them with duplicates enabled', () => {
    const yaml = (duplicates: boolean) =>
      `style: { duplicates: ${duplicates}, hierarchy: unrestricted }\ncontents:\n  First:\n    '': { path: manage.py }\n  Second:\n    '': { path: guestbook/../manage.py, title: Again }\n`
    assert.deepEqual(
      diagnostics(() => resolve(yaml(false))),
      [
        "book.yaml:5:3: Second\n  path 'guestbook/../manage.py' resolves to 'manage.py' is already referenced at book.yaml:3:3 (First)\n  Give one occurrence another place, or allow repeated files with style.duplicates.",
      ]
    )
    assert.deepEqual(outline(resolve(yaml(true))), ['1 First [manage.py]', '1 Again [manage.py]'])
  })

  it('repeats directories freely', () => {
    const root = resolve(book)
    const tests = outline(root).filter(line => line.endsWith('[guestbook/accounts/tests]'))
    assert.equal(tests.length, 2)
  })

  it('materializes inherited presentation per occurrence', () => {
    const yaml = `presentation: { lineNumbers: true }\ncontents:\n  guestbook:\n    accounts:\n      '': { presentation: { lineNumbers: false, showPath: true } }\n      models.py:\n        '': { presentation: { pageBreakBefore: true } }\n    settings.py:\n`
    const root = resolve(yaml)
    const [dir] = root.children!.items
    const [accounts, settings] = dir.children!.items
    const [models] = accounts.children!.items
    assert.deepEqual(root.metadata?.presentation, { lineNumbers: true })
    assert.deepEqual(dir.metadata?.presentation, { lineNumbers: true })
    assert.deepEqual(accounts.metadata?.presentation, { lineNumbers: false, showPath: true })
    assert.deepEqual(models.metadata?.presentation, { lineNumbers: false, showPath: true, pageBreakBefore: true })
    assert.deepEqual(settings.metadata?.presentation, { lineNumbers: true })
    assert.equal('highlighting' in settings.metadata!.presentation!, false)
  })

  it('records content hints on files', () => {
    const root = resolve(
      "contents:\n  README.md:\n    '': { content: { format: text } }\n  manage.py:\n    '': { content: { language: python } }\n"
    )
    assert.deepEqual(
      root.children!.items.map(n => n.metadata?.content),
      [{ format: 'text' }, { language: 'python' }]
    )
  })

  it('rejects files that are not valid UTF-8', () => {
    const corpus: Corpus = {
      list: () => [{ name: 'latin1.txt', kind: 'file' }],
      read: () => new Uint8Array([0x63, 0x61, 0x66, 0xe9]),
    }
    assert.match(diagnostics(() => resolve('contents:\n  latin1.txt:\n', corpus))[0], /not valid UTF-8 text/)
  })
})

describe('composition output', () => {
  it('describes an inventory and selects the same files when read back', () => {
    const files_ = guestbook()
    const root = inventory(treeCorpus(files_), {
      mode: 'tree',
      root: 'src',
      include: ['**/*.py'],
      exclude: ['**/migrations/**'],
      git: 'off',
    })
    const yaml = emitComposition(root)
    assert.equal(
      yaml,
      `root: src
include:
  - '**/*.py'
exclude:
  - '**/migrations/**'
git: off
contents:
  guestbook:
    accounts:
      models.py:
      permissions.py:
      tests:
        test_models.py:
        test_permissions.py:
      views.py:
    messages:
      models.py:
      views.py:
    settings.py:
  manage.py:
`
    )
    const loaded = loadComposition(yaml, 'skeleton.yaml')
    assert.deepEqual(loaded.settings, { root: 'src', git: 'off', include: ['**/*.py'], exclude: ['**/migrations/**'] })
    const reread = resolveComposition(loaded, treeCorpus(files_))
    assert.deepEqual(files(reread), files(root))
    assert.deepEqual(
      outline(reread).map(line => line.split(' [')[1]),
      outline(root).map(line => line.split(' [')[1])
    )
  })

  it('quotes names whose spelling YAML would change, and keeps display titles', () => {
    const root: Node = {
      metadata: { inventory: { root: '.', include: [], git: 'auto' } },
      children: {
        ordered: true,
        items: ['10', 'null', 'true', 'a: b', '#x'].map(name => ({
          title: name,
          metadata: { source: { kind: 'file', path: name } },
        })),
      },
    }
    ;(root.children!.items as Node[]).push({ title: 'Shown', metadata: { source: { kind: 'file', path: 'other' } } })
    const yaml = emitComposition(root)
    assert.equal(
      yaml,
      "include: []\ncontents:\n  '10':\n  'null':\n  'true':\n  'a: b':\n  '#x':\n  other:\n    '': { title: Shown }\n"
    )
    assert.deepEqual(loadComposition(yaml).settings.include, [])
  })

  it('emits an empty root for an empty inventory', () => {
    assert.equal(emitComposition({ metadata: { inventory: { root: '.', git: 'auto' } } }), 'contents: {}\n')
  })

  it('rejects trees that are not path-backed inventories', () => {
    assert.match(
      diagnostics(() => emitComposition({ title: 'Notes', children: { ordered: true, items: [{ title: 'A' }] } }))[0],
      /no portable inventory root/
    )
    const inv = { inventory: { root: '.', git: 'auto' as const } }
    assert.match(
      diagnostics(() => emitComposition({ metadata: inv, children: { ordered: true, items: [{ title: 'A' }] } }))[0],
      /node \/0 \("A"\) has no source path/
    )
    assert.match(
      diagnostics(() =>
        emitComposition({
          metadata: inv,
          children: { ordered: true, items: [{ metadata: { source: { kind: 'file', path: 'a/b.py' } } }] },
        })
      )[0],
      /is not an immediate child of '\.'/
    )
    assert.match(
      diagnostics(() =>
        emitComposition({
          metadata: inv,
          children: { ordered: true, items: [{ metadata: { source: { kind: 'directory', path: 'a' } } }] },
        })
      )[0],
      /directory node \/0 has no children/
    )
    assert.match(
      diagnostics(() => emitComposition({ metadata: { source: { kind: 'file', path: '/abs' } } }))[0],
      /metadata\.source\.path must match pattern/
    )
  })
})
