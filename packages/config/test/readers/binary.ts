import { beforeEach, describe, it } from "vitest"
import * as assert from "node:assert/strict"
import * as fs from "node:fs"
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const testState = {}
const require = createRequire(import.meta.url)

const api = {}
const testBin = fileURLToPath(new URL('../config/test.binary', import.meta.url))

beforeEach(function () {
  testState.bin = require('../../src/lib/readers/binary').default
})

describe('binary', function () {
  it('module is required', function () {
    assert.ok(testState.bin)
  })

  it('has a load function', function () {
    assert.ok(typeof testState.bin.load === 'function')
  })

  it('has a loadPromise function', function () {
    assert.ok(typeof testState.bin.loadPromise === 'function')
  })

  it('loads the test binary file', function () {
    const result = testState.bin.load(testBin)
    assert.ok(Buffer.isBuffer(result))
    assert.equal(result.length, 120)
    assert.deepEqual(result, fs.readFileSync(testBin))
  })

  it('loads the test binary file with a promise', async function () {
    const result = await testState.bin.loadPromise(testBin)
    assert.equal(result.path, testBin)
    assert.ok(Buffer.isBuffer(result.data))
    assert.equal(result.data.length, 120)
    assert.deepEqual(result.data, fs.readFileSync(testBin))
  })
})
