import { createRequire as __createRequire } from 'node:module'
import { fileURLToPath as __fileURLToPath } from 'node:url'
import { dirname as __pathDirname } from 'node:path'

const __nativeRequire = __createRequire(import.meta.url)
const require = (specifier) => {
  switch (specifier) {
    default: {
      const loaded = __nativeRequire(specifier)
      return loaded?.default ?? loaded
    }
  }
}
require.resolve = __nativeRequire.resolve
require.cache = __nativeRequire.cache
require.main = __nativeRequire.main
require.extensions = __nativeRequire.extensions
const module = { exports: {} }
const exports = module.exports
const __filename = __fileURLToPath(import.meta.url)
const __dirname = __pathDirname(__filename)
const assert = require('node:assert/strict')
const { beforeEach, describe, it } = require('node:test')
const fs = require('node:fs')
const path = require('node:path')

beforeEach(function () {
  this.bin = require('../../src/lib/readers/binary')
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


const __cjsDefault = module.exports
export default __cjsDefault
