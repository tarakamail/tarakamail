import { createRequire as __createRequire } from 'node:module'
import { fileURLToPath as __fileURLToPath } from 'node:url'
import { dirname as __pathDirname } from 'node:path'
import * as __cjsImport0 from '@tarakamail/test-fixtures'

const __nativeRequire = __createRequire(import.meta.url)
const require = (specifier) => {
  switch (specifier) {
    case '@tarakamail/test-fixtures': return __cjsImport0.default ?? __cjsImport0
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
'use strict'

const assert = require('node:assert/strict')
const { describe, it } = require('node:test')

const { makePlugin } = require('@tarakamail/test-fixtures')

describe('reseed_rng', () => {
    describe('hook_init_child', () => {
        it('calls Math.seedrandom with a hex string and calls next', (t, done) => {
            const plugin = makePlugin('reseed_rng', { register: false })
            let called = false
            let calledArg
            Math.seedrandom = (arg) => {
                called = true
                calledArg = arg
            }
            plugin.hook_init_child((rc) => {
                delete Math.seedrandom
                assert.equal(rc, undefined)
                assert.ok(called, 'Math.seedrandom should have been called')
                assert.equal(typeof calledArg, 'string')
                assert.ok(calledArg.length > 0)
                done()
            })
        })

        it('throws when Math.seedrandom is not defined', () => {
            const plugin = makePlugin('reseed_rng', { register: false })
            delete Math.seedrandom
            assert.throws(() => plugin.hook_init_child(() => {}), /Math\.seedrandom is not a function/)
        })
    })
})


const __cjsDefault = module.exports
export default __cjsDefault
