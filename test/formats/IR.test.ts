import { describe, it } from 'node:test'
import * as assert from 'node:assert/strict'
import ParseError from '../../src/core/ParseError.js'
import formats from '../../src/core/formats.js'
import type IRNode from '../../src/core/IRNode.js'
import IR from '../../src/formats/IR.js'
import { assertEqualsIR } from '../testing.js'

// Nominal

const irFormat = formats[0]
const ir = new IR(irFormat)
describe('IR formatter', () => {
  it('parses a minimal JSON tree', () => {
    const json = `{
    "title": "root"
  }`

    const doc = ir.parse(json)

    assertEqualsIR(doc.root, {
      title: 'root',
    })
  })

  it('round-trips cleanly with write + parse', () => {
    const original: IRNode = {
      title: 'section',
      content: 'hello',
      children: { ordered: true, items: [{ title: 'child', content: 'world' }] },
    }

    const printed = ir.emit({ root: original, format: irFormat })
    const parsed = ir.parse(printed)

    assertEqualsIR(parsed.root, original)
  })

  it('round-trips metadata, including unknown namespaces and empty values', () => {
    const original: IRNode = {
      metadata: { document: { authors: ['A'] }, 'x-vendor': { nested: [[1, 'two', null], { deep: [false, 0] }] } },
      children: {
        ordered: true,
        items: [
          { title: '', content: '', metadata: {} },
          { title: 'absent' },
          { metadata: { empty: [], text: '', zero: 0, no: false, nothing: null, obj: {} } },
        ],
      },
    }
    const parsed = ir.parse(ir.emit({ root: structuredClone(original), format: irFormat })).root
    assert.deepEqual(parsed, original)
    assert.equal('metadata' in parsed.children!.items[1], false)
    assert.deepEqual(parsed.children!.items[0].metadata, {})
  })

  it('treats undefined metadata properties as absent', () => {
    const printed = ir.emit({ root: { metadata: { a: undefined, b: 1 } }, format: irFormat })
    assert.equal(printed, '{"metadata":{"b":1}}')
  })

  it('accepts shared acyclic metadata values', () => {
    const shared = { tags: ['a'] }
    const printed = ir.emit({ root: { metadata: { one: shared, two: shared } }, format: irFormat })
    assert.equal(printed, '{"metadata":{"one":{"tags":["a"]},"two":{"tags":["a"]}}}')
  })

  it('rejects metadata that cannot serialize faithfully, with its location', () => {
    const cyclic: Record<string, unknown> = {}
    cyclic.self = { back: cyclic }
    const sparse = [1, , 3] // eslint-disable-line no-sparse-arrays
    const cases: [unknown, RegExp][] = [
      [{ a: { b: NaN } }, /node \/0 \("x"\): metadata\.a\.b: NaN is not a finite number/],
      [{ a: Infinity }, /metadata\.a: Infinity is not a finite number/],
      [{ a: () => 1 }, /metadata\.a: function is not a JSON value/],
      [{ a: 1n }, /metadata\.a: bigint is not a JSON value/],
      [{ a: Symbol('s') }, /metadata\.a: symbol is not a JSON value/],
      [{ 'odd key': new Date(0) }, /metadata\["odd key"\]: instance of Date/],
      [{ a: [1, undefined] }, /metadata\.a\[1\]: array elements must be defined/],
      [{ a: sparse }, /metadata\.a\[1\]: array elements must be defined/],
      [{ a: { toJSON: () => 1 } }, /metadata\.a: custom toJSON/],
      [cyclic, /metadata\.self\.back: cyclic reference/],
      [[1], /metadata: must be a JSON object/],
      [null, /metadata: must be a JSON object/],
    ]
    for (const [metadata, message] of cases) {
      const root = {
        children: { ordered: true, items: [{ title: 'x', metadata }] },
      } as unknown as IRNode
      assert.throws(() => ir.emit({ root, format: irFormat }), message)
    }
  })

  it('rejects non-finite numbers and non-object metadata in parsed IR', () => {
    assert.throws(() => ir.parse('{"metadata":{"big":1e999}}'), /metadata\.big: Infinity is not a finite number/)
    assert.throws(() => ir.parse('{"metadata":[]}'), ParseError)
    assert.throws(() => ir.parse('{"metadata":"x"}'), ParseError)
  })

  it('keeps old metadata-free IR valid', () => {
    const doc = ir.parse('{"title":"t","content":"c","children":{"ordered":false,"items":[{"title":"a"}]}}')
    assert.deepEqual(doc.root, { title: 't', content: 'c', children: { ordered: false, items: [{ title: 'a' }] } })
  })

  // Error

  it('throws ParseError on invalid JSON syntax', () => {
    const input = `{ title: "no quotes" }` // malformed JSON

    assert.throws(() => ir.parse(input), ParseError)
  })

  it('throws ParseError on invalid IR shape', () => {
    const input = JSON.stringify({
      title: 'missing children ordered',
      children: {
        items: [],
      },
    })

    assert.throws(() => ir.parse(input), ParseError)
  })
})
