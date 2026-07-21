import { createRequire as __createRequire } from 'node:module'
import { fileURLToPath as __fileURLToPath } from 'node:url'
import { dirname as __pathDirname } from 'node:path'
import * as __cjsImport0 from '@tarakamail/constants'
import * as __cjsImport1 from '@tarakamail/test-fixtures'
import * as __cjsImport2 from '@tarakamail/core/outbound'

const __nativeRequire = __createRequire(import.meta.url)
const require = (specifier) => {
  switch (specifier) {
    case '@tarakamail/constants': return __cjsImport0.default ?? __cjsImport0
    case '@tarakamail/test-fixtures': return __cjsImport1.default ?? __cjsImport1
    case '@tarakamail/core/outbound': return __cjsImport2.default ?? __cjsImport2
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

const assert = require('node:assert')
const { describe, it, beforeEach, before } = require('node:test')

const { makeConnection, makePlugin } = require('@tarakamail/test-fixtures')

const mockOutbound = require('@tarakamail/core/outbound')

before(() => {
    require('@tarakamail/constants').import(global)

})

function buildConnection(opts = {}) {
    const conn = makeConnection({ withTxn: true })
    if (opts.relaying !== undefined) conn.relaying = opts.relaying
    return conn
}

describe('queue/deliver', () => {
    describe('hook_queue_outbound', () => {
        let plugin, conn

        beforeEach(() => {
            plugin = makePlugin('queue/deliver')
            mockOutbound.send_trans_email = () => {}
        })

        it('calls next() when connection is not relaying', (t, done) => {
            conn = buildConnection({ relaying: false })
            plugin.hook_queue_outbound((rc) => {
                assert.equal(rc, undefined)
                done()
            }, conn)
        })

        it('calls next() when connection is undefined', (t, done) => {
            plugin.hook_queue_outbound((rc) => {
                assert.equal(rc, undefined)
                done()
            }, undefined)
        })

        it('calls outbound.send_trans_email when relaying is true', (t, done) => {
            conn = buildConnection({ relaying: true })
            mockOutbound.send_trans_email = (txn, next) => {
                assert.equal(txn, conn.transaction)
                next(OK)
            }
            plugin.hook_queue_outbound((rc) => {
                assert.equal(rc, OK)
                done()
            }, conn)
        })

        it('passes transaction to outbound.send_trans_email', (t, done) => {
            conn = buildConnection({ relaying: true })
            let capturedTxn
            mockOutbound.send_trans_email = (txn, next) => {
                capturedTxn = txn
                next(OK)
            }
            plugin.hook_queue_outbound(() => {
                assert.equal(capturedTxn, conn.transaction)
                done()
            }, conn)
        })
    })
})


const __cjsDefault = module.exports
export default __cjsDefault
