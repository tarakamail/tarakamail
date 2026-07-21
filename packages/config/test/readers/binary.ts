import { beforeEach, describe, it } from "node:test"
import * as assert from "node:assert/strict"
import * as fs from "node:fs"
import * as path from "node:path"
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)

const api = {}

beforeEach(function () {
  this.bin = require('../../src/lib/readers/binary').default
})

describe('binary', function () {
  it('module is required', function () {
    assert.ok(this.bin)
  })

  it('has a load function', function () {
    assert.ok(typeof this.bin.load === 'function')
  })

  it('has a loadPromise function', function () {
    assert.ok(typeof this.bin.loadPromise === 'function')
  })

  it('loads the test binary file', function () {
    const testBin = path.join('test', 'config', 'test.binary')
    const result = this.bin.load(testBin)
    assert.ok(Buffer.isBuffer(result))
    assert.equal(result.length, 120)
    assert.deepEqual(result, fs.readFileSync(testBin))
  })

  it('loads the test binary file with a promise', async function () {
    const testBin = path.join('test', 'config', 'test.binary')
    const result = await this.bin.loadPromise(testBin)
    assert.equal(result.path, testBin)
    assert.ok(Buffer.isBuffer(result.data))
    assert.equal(result.data.length, 120)
    assert.deepEqual(result.data, fs.readFileSync(testBin))
  })
})
