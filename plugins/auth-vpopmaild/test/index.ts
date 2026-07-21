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

const assert = require('node:assert/strict')
const path = require('node:path')
const { describe, it, beforeEach } = require('node:test')

const { makeConnection, makePlugin } = require('@tarakamail/test-fixtures')

const _set_up = () => {
    state.backup = {}

    state.plugin = makePlugin('auth/auth_vpopmaild', { register: false })
    state.plugin.inherits('auth/auth_base')

    // reset the config/root_path
    state.plugin.config.root_path = path.resolve(__dirname, 'config')
    state.plugin.cfg = state.plugin.config.get('auth_vpopmaild.ini')

    state.connection = makeConnection()
    state.connection.capabilities = null
}

describe('hook_capabilities', () => {
    beforeEach(_set_up)

    it('no TLS', (t, done) => {
        state.plugin.hook_capabilities((rc, msg) => {
            assert.equal(undefined, rc)
            assert.equal(undefined, msg)
            assert.equal(null, state.connection.capabilities)
            done()
        }, state.connection)
    })

    it('with TLS', (t, done) => {
        state.connection.tls.enabled = true
        state.connection.capabilities = []
        state.plugin.hook_capabilities((rc, msg) => {
            assert.equal(undefined, rc)
            assert.equal(undefined, msg)
            assert.ok(state.connection.capabilities.length)
            done()
        }, state.connection)
    })

    it('with TLS, sysadmin', (t, done) => {
        state.connection.tls.enabled = true
        state.connection.capabilities = []
        state.plugin.hook_capabilities((rc, msg) => {
            assert.equal(undefined, rc)
            assert.equal(undefined, msg)
            assert.ok(state.connection.capabilities.length)
            done()
        }, state.connection)
    })
})

describe('get_vpopmaild_socket', () => {
    beforeEach(_set_up)

    it('any', () => {
        const socket = state.plugin.get_vpopmaild_socket('foo@localhost.com')
        assert.ok(socket)
        socket.destroy()
    })
})

describe('get_plain_passwd', () => {
    beforeEach(_set_up)

    it('matt@example.com', (t, done) => {
        if (state.plugin.cfg['example.com'].sysadmin) {
            state.plugin.get_plain_passwd('matt@example.com', (pass) => {
                assert.ok(pass)
                done()
            })
        } else {
            done()
        }
    })
})


const __cjsDefault = module.exports
export default __cjsDefault
