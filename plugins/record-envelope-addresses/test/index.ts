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
const state = {}
'use strict'

const assert = require('node:assert')
const { describe, it, beforeEach } = require('node:test')

const { callMail, callRcpt, makeConnection, makePlugin } = require('@tarakamail/test-fixtures')

const _set_up = () => {
    state.plugin = makePlugin('record_envelope_addresses')
    state.connection = makeConnection({ withTxn: true })
}

describe('record_envelope_addresses', () => {
    beforeEach(_set_up)

    describe('hook_mail', () => {
        it('adds X-Envelope-From header from MAIL FROM address', (t, done) => {
            callMail(state.plugin, state.connection, 'sender@example.com').then(() => {
                const vals = state.connection.transaction.header.get_all('X-Envelope-From')
                assert.equal(vals.length, 1, 'header was added')
                assert.equal(vals[0], 'sender@example.com')
                done()
            })
        })

        it('does not throw when connection has no transaction', (t, done) => {
            state.connection.transaction = null
            callMail(state.plugin, state.connection, 'sender@example.com').then(() => {
                assert.ok(true, 'next was called without error')
                done()
            })
        })
    })

    describe('hook_rcpt', () => {
        it('adds X-Envelope-To header from RCPT TO address', (t, done) => {
            callRcpt(state.plugin, state.connection, 'rcpt@example.com').then(() => {
                const vals = state.connection.transaction.header.get_all('X-Envelope-To')
                assert.equal(vals.length, 1, 'header was added')
                assert.equal(vals[0], 'rcpt@example.com')
                done()
            })
        })

        it('adds X-Envelope-To header for each recipient', (t, done) => {
            Promise.all([
                callRcpt(state.plugin, state.connection, 'one@example.com'),
                callRcpt(state.plugin, state.connection, 'two@example.com'),
            ]).then(() => {
                const vals = state.connection.transaction.header.get_all('X-Envelope-To')
                assert.equal(vals.length, 2, 'two headers added')
                assert.equal(vals[0], 'one@example.com')
                assert.equal(vals[1], 'two@example.com')
                done()
            })
        })

        it('does not throw when connection has no transaction', (t, done) => {
            state.connection.transaction = null
            callRcpt(state.plugin, state.connection, 'rcpt@example.com').then(() => {
                assert.ok(true, 'next was called without error')
                done()
            })
        })
    })
})


const __cjsDefault = module.exports
export default __cjsDefault
