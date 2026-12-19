import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { CorpusResolver, treeCorpus, type Corpus, type CorpusEntry } from '../src/corpus.js'
import { discover, inventory } from '../src/discovery.js'
import type { FSTree } from '../src/fstree.js'
import DiagnosticError from '../src/core/DiagnosticError.js'
import type IRNode from '../src/core/IRNode.js'

const tree = (entries: Record<string, FSTree | Record<string, unknown>>): FSTree =>
  new Map(
    Object.entries(entries).map(([name, value]) => [
      name,
      typeof value === 'string' || value instanceof Map ? value : tree(value as Record<string, FSTree>),
    ])
  )

const project = () =>
  tree({
    'manage.py': '',
    'README.md': '# Guestbook\n',
    guestbook: {
      'settings.py': 'DEBUG = True\n',
      accounts: {
        '__init__.py': '',
        'models.py': 'class Account: ...\n',
        migrations: { '0001_initial.py': '' },
        tests: { 'test_models.py': 'def test(): ...\n' },
      },
      static: { 'logo.svg': '<svg/>' },
    },
    '.git': { HEAD: 'ref: refs/heads/main\n' },
    '.env': 'SECRET=1\n',
  })

/** Wraps a corpus to record reads and reverse directory enumeration order. */
function instrument(corpus: Corpus) {
  const reads: string[] = []
  const wrapped: Corpus = {
    list: path => [...corpus.list(path)].reverse(),
    read: path => {
      reads.push(path)
      return corpus.read(path)
    },
  }
  return { corpus: wrapped, reads }
}

const paths = (node: IRNode<{ source?: { path: string } }>): string[] => [
  ...(node.metadata?.source ? [node.metadata.source.path] : []),
  ...(node.children?.items.flatMap(paths) ?? []),
]

describe('discovery', () => {
  it('selects eligible files in code point order, omitting Git data and empty directories', () => {
    const { files } = discover(new CorpusResolver(treeCorpus(project())), {
      include: ['**/*.py'],
      exclude: ['**/migrations/**'],
    })
    assert.deepEqual(files, [
      'guestbook/accounts/__init__.py',
      'guestbook/accounts/models.py',
      'guestbook/accounts/tests/test_models.py',
      'guestbook/settings.py',
      'manage.py',
    ])
  })

  it('includes hidden names and treats numeric and content names as ordinary', () => {
    const corpus = treeCorpus(tree({ '10': '', '2': '', 'content.md': '', 'content.py': '', '.env': '' }))
    assert.deepEqual(discover(new CorpusResolver(corpus), {}).files, ['.env', '10', '2', 'content.md', 'content.py'])
  })

  it('applies a Git ignore filter to files and directories', () => {
    const base = treeCorpus(project())
    const corpus: Corpus = {
      ...base,
      ignored: (path, kind) => path === '.env' || (kind === 'directory' && path === 'guestbook/static'),
    }
    const { files } = discover(new CorpusResolver(corpus), {})
    assert.equal(files.includes('.env'), false)
    assert.equal(files.includes('guestbook/static/logo.svg'), false)
    assert.equal(files.includes('README.md'), true)
  })

  it('does not follow directory links and diagnoses unsafe eligible links', () => {
    const entries: Record<string, CorpusEntry[]> = {
      '.': [
        { name: 'a.py', kind: 'file' },
        { name: 'linked.py', kind: 'file', symlink: true },
        { name: 'linked-dir', kind: 'directory', symlink: true },
        { name: 'outside.py', kind: 'other', symlink: true, unsafe: 'escapes' },
        { name: 'broken.txt', kind: 'other', symlink: true, unsafe: 'dangling' },
      ],
    }
    const corpus: Corpus = { list: path => entries[path], read: () => '' }
    assert.throws(
      () => discover(new CorpusResolver(corpus), {}),
      (error: DiagnosticError) => {
        assert.deepEqual(error.diagnostics, [
          "eligible symbolic link 'broken.txt' has no target; exclude it or fix the link",
          "eligible symbolic link 'outside.py' points outside the root; exclude it or fix the link",
        ])
        return true
      }
    )
    assert.deepEqual(discover(new CorpusResolver(corpus), { include: ['*.py'], exclude: ['outside.py'] }).files, [
      'a.py',
      'linked.py',
    ])
  })

  it('reports an unreadable directory needed for discovery', () => {
    const corpus: Corpus = {
      list: path => {
        if (path === 'locked') throw new Error('EACCES')
        return [{ name: 'locked', kind: 'directory' }]
      },
      read: () => '',
    }
    assert.throws(() => discover(new CorpusResolver(corpus), {}), /cannot read directory 'locked': EACCES/)
  })
})

describe('inventory', () => {
  it('builds a tree inventory without reading any file', () => {
    const { corpus, reads } = instrument(treeCorpus(project()))
    const root = inventory(corpus, { mode: 'tree', root: '.', include: ['**/*.py'], git: 'auto' })
    assert.deepEqual(reads, [])
    assert.deepEqual(root.metadata, { inventory: { root: '.', include: ['**/*.py'], git: 'auto' } })
    const guestbook = root.children!.items[0]
    assert.equal(guestbook.title, 'guestbook')
    assert.deepEqual(guestbook.metadata, { source: { kind: 'directory', path: 'guestbook' } })
    const accounts = guestbook.children!.items[0]
    assert.deepEqual(
      accounts.children!.items.map(n => n.title),
      ['__init__.py', 'migrations', 'models.py', 'tests']
    )
    const models = accounts.children!.items[2]
    assert.deepEqual(models, {
      title: 'models.py',
      metadata: { source: { kind: 'file', path: 'guestbook/accounts/models.py' } },
    })
  })

  it('agrees with literal mode, which adds exact file text', () => {
    const files = tree({ 'empty.py': '', 'crlf.txt': 'a\r\nb', 'bom.txt': '﻿a' })
    const treeRoot = inventory(treeCorpus(files), { mode: 'tree', git: 'off' })
    const literal = inventory(treeCorpus(files), { mode: 'literal', git: 'off' })
    assert.deepEqual(paths(literal), paths(treeRoot))
    assert.deepEqual(
      literal.children!.items.map(n => n.content),
      ['\uFEFFa', 'a\r\nb', '']
    )
    assert.equal(
      treeRoot.children!.items.every(n => !('content' in n)),
      true
    )
  })

  it('keeps the byte order mark and rejects invalid UTF-8 by path', () => {
    const bytes: Record<string, Uint8Array> = {
      'bom.txt': new Uint8Array([0xef, 0xbb, 0xbf, 0x61]),
      'latin1.txt': new Uint8Array([0x63, 0x61, 0x66, 0xe9]),
    }
    const corpus: Corpus = {
      list: () => Object.keys(bytes).map(name => ({ name, kind: 'file' })),
      read: path => bytes[path],
    }
    assert.throws(() => inventory(corpus, { mode: 'literal', git: 'off' }), /file 'latin1.txt' is not valid UTF-8 text/)
    delete bytes['latin1.txt']
    assert.equal(inventory(corpus, { mode: 'literal', git: 'off' }).children!.items[0].content, '\uFEFFa')
  })

  it('yields an empty root for an empty discovery and omits the record without a portable root', () => {
    assert.deepEqual(inventory(treeCorpus(project()), { mode: 'tree', include: [], git: 'off' }), {
      children: { ordered: true, items: [] },
    })
  })
})
