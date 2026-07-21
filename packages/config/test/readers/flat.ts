import { beforeEach, describe, it } from "vitest"
import * as assert from "node:assert"
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const testState = {}
const require = createRequire(import.meta.url)

const api = {}
const fixture = (name) => fileURLToPath(new URL(`../config/${name}`, import.meta.url))

beforeEach(function () {
  testState.flat = require('../../src/lib/readers/flat').default
})

describe('flat', function () {
  it('module is required', function () {
    assert.ok(testState.flat)
  })

  it('has a load function', function () {
    assert.ok(typeof testState.flat.load === 'function')
  })

  it('loads the test flat file, as list', function () {
    const result = testState.flat.load(fixture('test.flat'), 'list', null)
    assert.deepEqual(result, ['line1', 'line2', 'line3', 'line5'])
  })

  it('loads the test flat file, unspecified type', function () {
    const result = testState.flat.load(fixture('test.flat'), null, null)
    assert.deepEqual(result, 'line1')
  })

  it('returns hostname for empty "me"', function () {
    const result = testState.flat.load(fixture('me'), null, null)
    assert.ok(result)
  })
})
