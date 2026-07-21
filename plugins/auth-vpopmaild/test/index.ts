import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'
import assert from 'node:assert/strict'
import path from 'node:path'
import { describe, it, beforeEach } from 'vitest'
import { makeConnection, makePlugin } from '@tarakamail/test-fixtures'
const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

const state = {}
'use strict'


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

    it('no TLS', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        state.plugin.hook_capabilities((rc, msg) => {
            assert.equal(undefined, rc)
            assert.equal(undefined, msg)
            assert.equal(null, state.connection.capabilities)
            done()
        }, state.connection)

}))

    it('with TLS', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        state.connection.tls.enabled = true
        state.connection.capabilities = []
        state.plugin.hook_capabilities((rc, msg) => {
            assert.equal(undefined, rc)
            assert.equal(undefined, msg)
            assert.ok(state.connection.capabilities.length)
            done()
        }, state.connection)

}))

    it('with TLS, sysadmin', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        state.connection.tls.enabled = true
        state.connection.capabilities = []
        state.plugin.hook_capabilities((rc, msg) => {
            assert.equal(undefined, rc)
            assert.equal(undefined, msg)
            assert.ok(state.connection.capabilities.length)
            done()
        }, state.connection)

}))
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

    it('matt@example.com', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        if (state.plugin.cfg['example.com'].sysadmin) {
            state.plugin.get_plain_passwd('matt@example.com', (pass) => {
                assert.ok(pass)
                done()
            })
        } else {
            done()
        }

}))
})
