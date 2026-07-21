import { beforeEach, describe, it } from "vitest"
import * as assert from "node:assert"
import { createRequire } from 'node:module'

const testState = {}
const require = createRequire(import.meta.url)

const api = {}

beforeEach(function () {
  testState.yaml = require('../../src/lib/readers/structured').default
})

describe('yaml', function () {
  it('module is required', function () {
    assert.ok(testState.yaml)
  })

  it('has a load function', function () {
    assert.ok(typeof testState.yaml.load === 'function')
  })

  it('loads the test yaml file', function () {
    const result = testState.yaml.load('test/config/test.yaml', 'yaml')
    assert.strictEqual(result.main.bool_true, true)
    assert.equal(result.matt, 'waz here')
    assert.ok(result.array.length)
    assert.ok(result.objecty['has a property'])
  })
})
