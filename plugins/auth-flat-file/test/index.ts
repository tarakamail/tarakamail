import assert from 'node:assert'
import { describe, it, beforeEach } from 'vitest'
import { callHook, makeConnection, makePlugin } from '@tarakamail/test-fixtures'

'use strict'


describe('auth/flat_file', () => {
    let plugin

    beforeEach(() => {
        plugin = makePlugin('auth/flat_file', { register: false })
        plugin.inherits('auth/auth_base')
        plugin.loadFlatIni()
    })

    describe('load_flat_ini', () => {
        it('populates cfg.users as an object', () => {
            assert.ok(typeof plugin.cfg.users === 'object')
        })

        it('cfg.users defaults to empty object when not configured', () => {
            // default config has no real users
            assert.deepEqual(plugin.cfg.users, {})
        })
    })

    describe('hook_capabilities', () => {
        let conn

        beforeEach(() => {
            conn = makeConnection()
            conn.capabilities = []
            conn.notes.allowedAuthMethods = []
            conn.remote.isPrivate = false
            conn.tls.enabled = false
        })

        it('skips for public non-TLS connection', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            callHook(plugin, 'hook_capabilities', conn).then(({ rc }) => {
                assert.equal(rc, undefined)
                assert.equal(conn.capabilities.length, 0)
                done()
            })

}))

        it('adds AUTH methods for private connection (non-TLS)', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            conn.remote.isPrivate = true
            plugin.cfg.core.methods = 'PLAIN,LOGIN'
            callHook(plugin, 'hook_capabilities', conn).then(({ rc }) => {
                assert.equal(rc, undefined)
                assert.ok(
                    conn.capabilities.some((c) => c.startsWith('AUTH ')),
                    'AUTH capability should be present',
                )
                done()
            })

}))

        it('adds AUTH methods when TLS is enabled', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            conn.tls.enabled = true
            plugin.cfg.core.methods = 'PLAIN,LOGIN'
            callHook(plugin, 'hook_capabilities', conn).then(({ rc }) => {
                assert.equal(rc, undefined)
                assert.ok(conn.capabilities.some((c) => c.startsWith('AUTH ')))
                done()
            })

}))

        it('sets allowed_auth_methods on connection notes', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            conn.tls.enabled = true
            plugin.cfg.core.methods = 'PLAIN,LOGIN'
            callHook(plugin, 'hook_capabilities', conn).then(() => {
                assert.deepEqual(conn.notes.allowedAuthMethods, ['PLAIN', 'LOGIN'])
                done()
            })

}))

        it('does not add AUTH when no methods configured', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            conn.tls.enabled = true
            plugin.cfg.core.methods = null
            callHook(plugin, 'hook_capabilities', conn).then(() => {
                assert.equal(conn.capabilities.length, 0)
                done()
            })

}))
    })

    describe('get_plain_passwd', () => {
        beforeEach(() => {
            plugin.cfg.users = { alice: 'secret', bob: 'hunter2' }
        })

        it('returns password for known user', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            plugin.getPlainPasswd('alice', {}, (pw) => {
                assert.equal(pw, 'secret')
                done()
            })

}))

        it('calls cb with no args for unknown user', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            plugin.getPlainPasswd('unknown', {}, (pw) => {
                assert.equal(pw, undefined)
                done()
            })

}))

        it('handles multiple users', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            plugin.getPlainPasswd('bob', {}, (pw) => {
                assert.equal(pw, 'hunter2')
                done()
            })

}))

        it('coerces password to string via toString()', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            plugin.cfg.users.numericuser = 12345
            plugin.getPlainPasswd('numericuser', {}, (pw) => {
                assert.equal(pw, '12345')
                done()
            })

}))
    })
})
