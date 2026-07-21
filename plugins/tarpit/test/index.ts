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
const { describe, it, beforeEach } = require('node:test')

const { makeConnection, makePlugin } = require('@tarakamail/test-fixtures')

describe('tarpit', () => {
    let plugin

    beforeEach(() => {
        plugin = makePlugin('tarpit', { register: false })
        plugin.config.get = () => ({ main: {} })
    })

    describe('register', () => {
        it('registers tarpit on all default hooks', () => {
            const registered = []
            plugin.register_hook = (hook) => registered.push(hook)
            plugin.register()
            assert.ok(registered.includes('connect'))
            assert.ok(registered.includes('ehlo'))
            assert.ok(registered.includes('mail'))
            assert.ok(registered.includes('rcpt'))
            assert.ok(registered.includes('data'))
            assert.ok(registered.includes('queue'))
            assert.ok(registered.includes('quit'))
        })

        it('registers only configured hooks when hooks_to_delay is set', () => {
            plugin.config.get = () => ({ main: { hooks_to_delay: 'ehlo, mail' } })
            const registered = []
            plugin.register_hook = (hook) => registered.push(hook)
            plugin.register()
            assert.deepEqual(registered, ['ehlo', 'mail'])
        })
    })

    describe('tarpit', () => {
        let conn

        beforeEach(() => {
            conn = makeConnection({ withTxn: true })
        })

        it('calls next immediately when no transaction', (t, done) => {
            conn.transaction = null
            plugin.tarpit((rc) => {
                assert.equal(rc, undefined)
                done()
            }, conn)
        })

        it('calls next immediately when no tarpit delay set', (t, done) => {
            // No tarpit note on connection or transaction
            plugin.tarpit((rc) => {
                assert.equal(rc, undefined)
                done()
            }, conn)
        })

        it('calls next immediately when connection.notes.tarpit is 0', (t, done) => {
            conn.notes.tarpit = 0
            plugin.tarpit((rc) => {
                assert.equal(rc, undefined)
                done()
            }, conn)
        })

        it('delays and calls next when connection.notes.tarpit is set', { timeout: 3000 }, (t, done) => {
            conn.notes.tarpit = 0.1
            const start = Date.now()
            plugin.tarpit((rc) => {
                assert.equal(rc, undefined)
                assert.ok(Date.now() - start >= 90, 'should have waited ~100ms')
                done()
            }, conn)
        })

        it('uses transaction.notes.tarpit when connection note is absent', { timeout: 3000 }, (t, done) => {
            conn.transaction.notes.tarpit = 0.1
            const start = Date.now()
            plugin.tarpit((rc) => {
                assert.equal(rc, undefined)
                assert.ok(Date.now() - start >= 90)
                done()
            }, conn)
        })
    })
})


const __cjsDefault = module.exports
export default __cjsDefault
