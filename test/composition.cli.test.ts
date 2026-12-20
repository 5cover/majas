import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Ajv } from 'ajv'
import { parse } from 'yaml'
import schema from '../schemas/composition.schema.json' with { type: 'json' }

for (const key of Object.keys(process.env)) if (key.startsWith('GIT_')) Reflect.deleteProperty(process.env, key)

const fixture = join(import.meta.dirname, 'fixtures', 'guestbook')
const cliPath = join(import.meta.dirname, '..', 'src', 'cli.ts')
const cli = (cwd: string, args: string[], input?: string) =>
  spawnSync(process.execPath, ['--import', import.meta.resolve('tsx'), cliPath, ...args], {
    cwd,
    input,
    encoding: 'utf8',
  })

let base: string
let checkout: string
before(() => {
  base = fs.realpathSync.native(fs.mkdtempSync(join(tmpdir(), 'majas-comp-')))
  checkout = join(base, 'checkout')
  fs.cpSync(fixture, checkout, { recursive: true })
})
after(() => fs.rmSync(base, { recursive: true, force: true }))

describe('composition CLI', () => {
  it('bootstraps a skeleton that checks and resolves to the same files', () => {
    const skeleton = cli(checkout, [
      '.',
      '-4',
      'fs',
      '--in-mode',
      'tree',
      '--in-include',
      '**/*.py',
      '--in-exclude',
      '**/migrations/**',
      '-2',
      'comp',
      '-o',
      join(base, 'skeleton.yaml'),
    ])
    assert.equal(skeleton.status, 0, skeleton.stderr)
    const check = cli(checkout, [join(base, 'skeleton.yaml'), '-4', 'comp', '--check'])
    assert.equal(check.status, 0, check.stderr)
    assert.equal(check.stdout, '')
    assert.equal(check.stderr, '')
  })

  it('warns for a skeleton destination inside its own selection', () => {
    const result = cli(checkout, ['.', '-4', 'fs', '--in-mode', 'tree', '-2', 'comp', '-o', 'book2.yaml'])
    assert.equal(result.status, 0)
    assert.match(result.stderr, /would become part of the input/)
    assert.equal(fs.existsSync(join(checkout, 'book2.yaml')), true)
  })

  it('checks the worked edition and names a new eligible file', () => {
    assert.equal(cli(checkout, ['book.yaml', '-4', 'comp', '--check']).status, 0)
    const added = join(checkout, 'guestbook', 'accounts', 'recovery.py')
    fs.writeFileSync(added, 'def recover(): ...\n')
    try {
      const result = cli(checkout, ['book.yaml', '-4', 'comp', '--check'])
      assert.equal(result.status, 1)
      assert.equal(result.stdout, '')
      assert.equal(
        result.stderr,
        "book.yaml: incomplete composition\n  Missing eligible path 'guestbook/accounts/recovery.py'\n  Add an occurrence or change the coverage filters.\n"
      )
      const converted = cli(checkout, ['book.yaml', '-4', 'comp', '-2', 'ir'])
      assert.equal(converted.status, 1)
      assert.equal(converted.stdout, '')
    } finally {
      fs.rmSync(added)
    }
  })

  it('rejects --check with a target or an output', () => {
    assert.match(cli(checkout, ['book.yaml', '-4', 'comp', '--check', '-2', 'ir']).stderr, /cannot be combined/)
    assert.match(cli(checkout, ['book.yaml', '-4', 'comp', '--check', '-o', 'x']).stderr, /cannot be combined/)
  })

  it('resolves against the working directory, from stdin or a composition elsewhere', () => {
    const yaml = 'root: checkout\ncontents:\n  manage.py:\n'
    fs.writeFileSync(join(base, 'outside.yaml'), yaml)
    const fromFile = cli(base, ['outside.yaml', '-4', 'comp', '-2', 'ir'])
    assert.equal(fromFile.status, 0, fromFile.stderr)
    const fromStdin = cli(base, ['-4', 'comp', '-2', 'ir'], yaml)
    assert.equal(fromStdin.status, 0, fromStdin.stderr)
    assert.equal(fromStdin.stdout, fromFile.stdout)
    const parsed = JSON.parse(fromFile.stdout) as { children: { items: { metadata: unknown }[] } }
    assert.deepEqual(parsed.children.items[0].metadata, { source: { kind: 'file', path: 'manage.py' } })
    const nested = join(checkout, 'guestbook')
    const parent = cli(nested, ['-4', 'comp', '-2', 'ir'], 'root: ..\ncontents:\n  manage.py:\n')
    assert.equal(parent.stdout, fromFile.stdout)
    const stdinError = cli(base, ['-4', 'comp', '--check'], 'contents:\n  missing.py:\n')
    assert.match(stdinError.stderr, /^<stdin>:2:3: missing\.py/)
  })

  it('gives the same result after moving the checkout', () => {
    const before = cli(checkout, ['book.yaml', '-4', 'comp', '-2', 'ir'])
    const moved = join(base, 'moved')
    fs.cpSync(checkout, moved, { recursive: true })
    const after = cli(moved, ['book.yaml', '-4', 'comp', '-2', 'ir'])
    assert.equal(after.status, 0, after.stderr)
    assert.equal(after.stdout, before.stdout)
  })

  it('keeps the self-hosted edition of majas complete', () => {
    const result = cli(join(import.meta.dirname, '..'), ['majas.book.yaml', '-4', 'comp', '--check'])
    assert.equal(result.status, 0, `${result.stderr}\nPlace new files in majas.book.yaml.`)
  })

  it('rejects a missing root directory', () => {
    const result = cli(base, ['-4', 'comp', '--check'], 'root: nowhere\ncontents: {}\n')
    assert.match(result.stderr, /root '.*nowhere' is not an existing directory/)
  })
})

describe('composition schema', () => {
  const validate = new Ajv({ allowUnionTypes: true }).compile(schema)
  const dir = join(import.meta.dirname, '..', 'schemas', 'examples')
  for (const kind of ['valid', 'invalid'] as const)
    for (const file of fs.readdirSync(join(dir, kind)))
      it(`${kind === 'valid' ? 'accepts' : 'rejects'} ${file}`, () => {
        const data: unknown = parse(fs.readFileSync(join(dir, kind, file), 'utf8'), { version: '1.2', schema: 'core' })
        assert.equal(validate(data), kind === 'valid', JSON.stringify(validate.errors))
      })
})
