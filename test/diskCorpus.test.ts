import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CorpusResolver } from '../src/corpus.js'
import type IRNode from '../src/core/IRNode.js'
import { discover } from '../src/discovery.js'
import { openDiskCorpus } from '../src/diskCorpus.js'

// Git hooks export repository variables such as GIT_INDEX_FILE; the fixtures are separate repositories.
for (const key of Object.keys(process.env)) if (key.startsWith('GIT_')) Reflect.deleteProperty(process.env, key)

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd, encoding: 'utf8' })

const write = (path: string, text = '') => {
  fs.mkdirSync(join(path, '..'), { recursive: true })
  fs.writeFileSync(path, text)
}

const files = async (root: string, gitMode: 'auto' | 'off' = 'auto') =>
  discover(new CorpusResolver(await openDiskCorpus(root, gitMode)), {}).files

let base: string
let repo: string
before(() => {
  base = fs.realpathSync.native(fs.mkdtempSync(join(tmpdir(), 'majas-disk-')))
  repo = join(base, 'repo')
  write(join(repo, '.gitignore'), '*.log\nbuild/\n')
  write(join(repo, 'tracked.py'))
  write(join(repo, 'keep.log'), 'tracked despite the pattern\n')
  write(join(repo, 'sub', 'inner.py'))
  write(join(repo, 'sub', 'inner.log'))
  git(repo, 'init', '-q')
  git(repo, 'add', '.gitignore', 'tracked.py', 'sub/inner.py')
  git(repo, 'add', '-f', 'keep.log')
  git(repo, 'commit', '-q', '-m', 'init')
  write(join(repo, 'new.py'))
  write(join(repo, 'new.log'))
  write(join(repo, 'build', 'out.py'))
})
after(() => fs.rmSync(base, { recursive: true, force: true }))

describe('disk corpus discovery', () => {
  it('traverses a directory outside any repository', async () => {
    const plain = join(base, 'plain')
    write(join(plain, 'a.log'))
    write(join(plain, '.hidden', 'b.py'))
    assert.deepEqual(await files(plain), ['.hidden/b.py', 'a.log'])
  })

  it('keeps tracked and untracked eligible files and omits ignored untracked ones', async () => {
    assert.deepEqual(await files(repo), ['.gitignore', 'keep.log', 'new.py', 'sub/inner.py', 'tracked.py'])
  })

  it('applies repository rules to a root below the repository root', async () => {
    assert.deepEqual(await files(join(repo, 'sub')), ['inner.py'])
  })

  it('applies repository rules in a linked working tree', async () => {
    const worktree = join(base, 'linked')
    git(repo, 'worktree', 'add', '-q', worktree)
    write(join(worktree, 'scratch.log'))
    write(join(worktree, 'scratch.py'))
    assert.deepEqual(await files(worktree), ['.gitignore', 'keep.log', 'scratch.py', 'sub/inner.py', 'tracked.py'])
  })

  it('stops filtering when Git is turned off, still omitting Git data', async () => {
    assert.deepEqual(await files(repo, 'off'), [
      '.gitignore',
      'build/out.py',
      'keep.log',
      'new.log',
      'new.py',
      'sub/inner.log',
      'sub/inner.py',
      'tracked.py',
    ])
  })

  it('fails visibly when a detected repository cannot be evaluated', async () => {
    const broken = join(base, 'broken')
    write(join(broken, '.git'), 'gitdir: missing-directory\n')
    write(join(broken, 'a.py'))
    await assert.rejects(openDiskCorpus(broken, 'auto'), /cannot evaluate the Git repository[\s\S]*--in-no-git/)
    assert.deepEqual(await files(broken, 'off'), ['a.py'])
  })

  it('reports whether Git would ignore a new file', async () => {
    const corpus = await openDiskCorpus(repo, 'auto')
    assert.equal(await corpus.ignoresNew('fresh.log'), true)
    assert.equal(await corpus.ignoresNew('fresh.yaml'), false)
  })

  it('rejects a missing root', async () => {
    await assert.rejects(openDiskCorpus(join(base, 'missing'), 'off'), /is not an existing directory/)
  })

  it('treats hard-linked names as distinct paths', async () => {
    const linked = join(base, 'hard')
    write(join(linked, 'a.py'), 'x')
    fs.linkSync(join(linked, 'a.py'), join(linked, 'b.py'))
    assert.deepEqual(await files(linked), ['a.py', 'b.py'])
  })

  it('matches names with their exact spelling', async () => {
    const resolver = new CorpusResolver(await openDiskCorpus(repo, 'off'))
    assert.deepEqual(resolver.lookup('sub/inner.py'), { entry: { name: 'inner.py', kind: 'file' } })
    assert.deepEqual(resolver.lookup('SUB/inner.py'), { error: "'SUB' does not exist (names are matched exactly)" })
  })
})

describe('disk corpus symbolic links', () => {
  let links: string | undefined
  before(() => {
    const dir = join(base, 'links')
    write(join(dir, 'root', 'real.py'), 'print(1)\n')
    write(join(dir, 'root', 'pkg', 'mod.py'))
    write(join(dir, 'secret.txt'), 'outside\n')
    try {
      fs.symlinkSync('real.py', join(dir, 'root', 'alias.py'), 'file')
      fs.symlinkSync('pkg', join(dir, 'root', 'pkglink'), 'dir')
      fs.symlinkSync(join('..', 'secret.txt'), join(dir, 'root', 'escape.txt'), 'file')
      fs.symlinkSync('nothing.py', join(dir, 'root', 'dangling.py'), 'file')
      links = join(dir, 'root')
    } catch {
      links = undefined
    }
  })

  it('allows in-root file links, skips directory links and diagnoses unsafe eligible links', async t => {
    if (!links) return t.skip('symbolic links are not available')
    const corpus = await openDiskCorpus(links, 'off')
    assert.deepEqual(discover(new CorpusResolver(corpus), { exclude: ['escape.txt', 'dangling.py'] }).files, [
      'alias.py',
      'pkg/mod.py',
      'real.py',
    ])
    assert.throws(
      () => discover(new CorpusResolver(corpus), {}),
      /dangling\.py' has no target[\s\S]*escape\.txt' points outside/
    )
    assert.equal(new TextDecoder().decode(corpus.read('alias.py') as Uint8Array), 'print(1)\n')
    assert.throws(() => corpus.read('escape.txt'), /resolves outside the root/)
    assert.deepEqual(new CorpusResolver(corpus).lookup('pkglink/mod.py'), { entry: { name: 'mod.py', kind: 'file' } })
  })
})

describe('filesystem inventory CLI', () => {
  const cli = (cwd: string, ...args: string[]) =>
    spawnSync(
      process.execPath,
      ['--import', import.meta.resolve('tsx'), join(import.meta.dirname, '..', 'src', 'cli.ts'), ...args],
      {
        cwd,
        encoding: 'utf8',
      }
    )

  it('records the input root relative to the working directory', () => {
    const result = cli(base, 'repo/sub', '-4', 'fs', '-2', 'ir')
    assert.equal(result.status, 0, result.stderr)
    assert.deepEqual(JSON.parse(result.stdout), {
      metadata: { inventory: { root: 'repo/sub', git: 'auto' } },
      children: {
        ordered: true,
        items: [{ title: 'inner.py', metadata: { source: { kind: 'file', path: 'inner.py' } } }],
      },
    })
  })

  it('interprets the document layout independently of reading file contents', () => {
    const root = join(base, 'layout')
    write(join(root, 'content.md'), 'Intro\r\n')
    write(join(root, '01 Setup.md'), '# Setup\n')

    for (const [flags, titles, contents, body] of [
      [[], ['01 Setup.md', 'content.md'], [undefined, undefined], undefined],
      [['--in-content'], ['01 Setup.md', 'content.md'], ['# Setup\n', 'Intro\r\n'], undefined],
      [['--in-document', '--in-order', 'nums'], ['Setup'], [undefined], undefined],
      [['--in-document', '--in-content', '--in-order', 'nums'], ['Setup'], ['# Setup\n'], 'Intro\r\n'],
    ] as const) {
      const result = cli(base, 'layout', '-4', 'fs', ...flags, '-2', 'ir')
      assert.equal(result.status, 0, result.stderr)
      const ir = JSON.parse(result.stdout) as IRNode
      assert.equal(ir.content, body)
      assert.deepEqual(
        ir.children?.items.map(node => node.title),
        titles
      )
      assert.deepEqual(
        ir.children?.items.map(node => node.content),
        contents
      )
    }

    fs.symlinkSync('missing', join(root, '02 Missing.md'))
    const result = cli(base, 'layout', '-4', 'fs', '--in-document', '--in-order', 'nums', '-2', 'ir')
    assert.equal(result.status, 0, result.stderr)
    assert.match(result.stdout, /"title":"Missing"/)
  })

  it('warns for a destination that would join its own input', () => {
    const result = cli(repo, '.', '-4', 'fs', '-2', 'ir', '-o', 'inventory.json')
    assert.equal(result.status, 0)
    assert.match(result.stderr, /output 'inventory\.json' would become part of the input/)
    assert.equal(result.stdout, '')
    assert.equal(fs.existsSync(join(repo, 'inventory.json')), true)
    const ignored = cli(repo, '.', '-4', 'fs', '-2', 'ir', '-o', 'inventory.log')
    assert.equal(ignored.stderr, '')
    assert.equal(ignored.status, 0, ignored.stderr)
    const filtered = cli(repo, '.', '-4', 'fs', '--in-include', '**/*.py', '-2', 'ir', '-o', 'x.json')
    assert.equal(filtered.status, 0, filtered.stderr)
  })

  it('rejects options that do not apply to the selected layout and explains the removed mode flag', () => {
    assert.match(
      cli(repo, '.', '-4', 'fs', '--in-order', 'nums', '-2', 'ir').stderr,
      /--in-order requires --in-document/
    )
    assert.match(
      cli(repo, '.', '-4', 'fs', '--in-document', '--in-include', '*', '-2', 'ir').stderr,
      /only applies to discovery/
    )
    assert.match(cli(repo, '.', '-4', 'fs', '--in-mode', 'tree', '-2', 'ir').stderr, /--in-mode was removed/)
  })
})
