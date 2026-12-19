import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { compileGlob, compileSelection } from '../src/glob.js'

const match = (pattern: string, path: string) => {
  const matcher = compileGlob(pattern)
  assert.equal(typeof matcher, 'function', String(matcher))
  return (matcher as (path: string) => boolean)(path)
}

describe('discovery patterns', () => {
  it('matches root-level and nested files with a globstar', () => {
    assert.equal(match('**/*.py', 'manage.py'), true)
    assert.equal(match('**/*.py', 'guestbook/accounts/models.py'), true)
    assert.equal(match('*.py', 'guestbook/models.py'), false)
  })

  it('matches names beginning with a dot', () => {
    assert.equal(match('**/*.py', '.hidden/x.py'), true)
    assert.equal(match('*', '.env'), true)
  })

  it('is case-sensitive', () => {
    assert.equal(match('*.PY', 'a.py'), false)
  })

  it('excludes a subtree at any depth', () => {
    assert.equal(match('**/migrations/**', 'guestbook/accounts/migrations/0001_initial.py'), true)
    assert.equal(match('**/migrations/**', 'migrations/x.py'), true)
  })

  it('rejects invalid patterns', () => {
    assert.equal(typeof compileGlob(''), 'string')
    assert.equal(typeof compileGlob('[ab'), 'string')
    const errors = compileSelection({ include: ['ok/**', '{a'], exclude: ['(b'] })
    assert.ok(Array.isArray(errors))
    assert.equal(errors.length, 2)
    assert.match(errors[0], /invalid include pattern "\{a"/)
    assert.match(errors[1], /invalid exclude pattern "\(b"/)
  })

  it('distinguishes absent and empty includes, and lets excludes win', () => {
    const all = compileSelection({}) as (path: string) => boolean
    const none = compileSelection({ include: [] }) as (path: string) => boolean
    const some = compileSelection({ include: ['**/*.py', 'README.md'], exclude: ['**/tests/**'] }) as (
      path: string
    ) => boolean
    assert.equal(all('anything'), true)
    assert.equal(none('anything'), false)
    assert.equal(some('README.md'), true)
    assert.equal(some('a/models.py'), true)
    assert.equal(some('a/tests/test_models.py'), false)
    assert.equal(some('a/notes.txt'), false)
  })
})
