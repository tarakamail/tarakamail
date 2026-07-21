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
  this.json = require('../../src/lib/readers/structured')
})

describe('json', function () {
  it('module is required', function () {
    assert.ok(this.json)
  })

  it('has a load function', function () {
    assert.ok(typeof this.json.load === 'function')
  })

  it('loads the test JSON file', function () {
    const result = this.json.load('test/config/test.json', 'json')
    // console.log(result);
    assert.equal(result.matt, 'waz here')
    assert.ok(result.array.length)
    assert.ok(result.objecty['has a property'])
  })
})


const __cjsDefault = module.exports
export default __cjsDefault
