import { describe, it } from "vitest"
import * as assert from "node:assert"
import regex from "../src/lib/regex"
const api = {}

describe('regex', function () {
  it('section', function () {
    assert.equal(regex.section.test('[foo]'), true)
    assert.equal(regex.section.test('bar'), false)
    assert.equal(regex.section.test('[bar'), false)
    assert.equal(regex.section.test('bar]'), false)
  })

  it('param', function () {
    assert.equal(regex.param.exec('foo=true')[1], 'foo')
    assert.equal(regex.param.exec(';foo=true'), undefined)
  })

  it('comment', function () {
    assert.equal(regex.comment.test('; true'), true)
    assert.equal(regex.comment.test('false'), false)
  })

  it('line', function () {
    assert.equal(regex.line.test(' boo '), true)
    assert.equal(regex.line.test('foo'), true)
  })

  it('blank', function () {
    assert.equal(regex.blank.test('foo'), false)
    assert.equal(regex.blank.test(' '), true)
  })

  it('is_integer', function () {
    assert.equal(regex.isInteger.test(1), true)
    assert.equal(regex.isInteger.test(''), false)
    assert.equal(regex.isInteger.test('a'), false)
  })

  it('is_float', function () {
    assert.equal(regex.isFloat.test('1.0'), true)
    assert.equal(regex.isFloat.test(''), false)
    assert.equal(regex.isFloat.test('45'), false)
  })

  it('is_truth', function () {
    assert.equal(regex.isTruth.test('no'), false)
    assert.equal(regex.isTruth.test('nope'), false)
    assert.equal(regex.isTruth.test('nuh uh'), false)
    assert.equal(regex.isTruth.test('yes'), true)
    assert.equal(regex.isTruth.test('true'), true)
    assert.equal(regex.isTruth.test(true), true)
  })

  it('is_array', function () {
    assert.equal(regex.isArray.test('foo=bar'), false)
    assert.equal(regex.isArray.test('foo'), false)
    assert.equal(regex.isArray.test('foo[]'), true)
  })
})
