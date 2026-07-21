import { beforeEach, describe, it } from "node:test"
import * as assert from "node:assert"
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)

const api = {}

beforeEach(function () {
  this.yaml = require('../../src/lib/readers/structured').default
})

describe('yaml', function () {
  it('module is required', function () {
    assert.ok(this.yaml)
  })

  it('has a load function', function () {
    assert.ok(typeof this.yaml.load === 'function')
  })

  it('loads the test yaml file', function () {
    const result = this.yaml.load('test/config/test.yaml', 'yaml')
    assert.strictEqual(result.main.bool_true, true)
    assert.equal(result.matt, 'waz here')
    assert.ok(result.array.length)
    assert.ok(result.objecty['has a property'])
  })
})
