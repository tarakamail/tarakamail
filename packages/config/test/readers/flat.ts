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
const assert = require('node:assert')
const { beforeEach, describe, it } = require('node:test')

beforeEach(function () {
  this.flat = require('../../src/lib/readers/flat')
})

describe('flat', function () {
  it('module is required', function () {
    assert.ok(this.flat)
  })

  it('has a load function', function () {
    assert.ok(typeof this.flat.load === 'function')
  })

  it('loads the test flat file, as list', function () {
    const result = this.flat.load('test/config/test.flat', 'list', null)
    assert.deepEqual(result, ['line1', 'line2', 'line3', 'line5'])
  })

  it('loads the test flat file, unspecified type', function () {
    const result = this.flat.load('test/config/test.flat', null, null)
    assert.deepEqual(result, 'line1')
  })

  it('returns hostname for empty "me"', function () {
    const result = this.flat.load('test/config/me', null, null)
    assert.ok(result)
  })
})


const __cjsDefault = module.exports
export default __cjsDefault
