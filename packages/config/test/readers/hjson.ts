import { beforeEach, describe, it } from "vitest"
import * as assert from "node:assert"
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const testState = {}
const require = createRequire(import.meta.url)

const api = {}

beforeEach(function () {
  testState.hjson = require('../../src/lib/readers/structured').default
})

describe('hjson', function () {
  it('module is required', function () {
    assert.ok(testState.hjson)
  })

  it('has a load function', function () {
    assert.ok(typeof testState.hjson.load === 'function')
  })

  it('loads the test HJSON file', function () {
    const result = testState.hjson.load(fileURLToPath(new URL('../config/test.hjson', import.meta.url)), 'hjson')
    // console.log(result)
    assert.equal(result.matt, 'waz here and also made comments')
    assert.ok(result.differentArray.length)
    assert.ok(result.object['has a property one'])
    assert.ok(result.object['has a property two'])
  })
})
