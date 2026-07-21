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
const path = require('node:path')

beforeEach(function () {
  this.hjson = require('../../src/lib/readers/structured')
})

describe('hjson', function () {
  it('module is required', function () {
    assert.ok(this.hjson)
  })

  it('has a load function', function () {
    assert.ok(typeof this.hjson.load === 'function')
  })

  it('loads the test HJSON file', function () {
    const result = this.hjson.load(path.join('test', 'config', 'test.hjson'), 'hjson')
    // console.log(result)
    assert.equal(result.matt, 'waz here and also made comments')
    assert.ok(result.differentArray.length)
    assert.ok(result.object['has a property one'])
    assert.ok(result.object['has a property two'])
  })
})


const __cjsDefault = module.exports
export default __cjsDefault
