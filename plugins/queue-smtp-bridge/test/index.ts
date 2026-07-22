import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'
import assert from 'node:assert'
import { describe, it, beforeEach, beforeAll } from 'vitest'
import { makeConnection, makePlugin } from '@tarakamail/test-fixtures'
import constants from '@tarakamail/core/constants'

'use strict'



describe('queue/smtp_bridge', () => {
    describe('hook_data_post', () => {
        let plugin, conn

        beforeEach(() => {
            plugin = makePlugin('queue/smtp_bridge')
            plugin.loadFlatIni()
            conn = makeConnection({ withTxn: true })
        })

        it('calls next() when no transaction', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            const connNoTxn = makeConnection()
            plugin.hookDataPost((rc) => {
                assert.equal(rc, undefined)
                done()
            }, connNoTxn)

}))

        it('copies auth_user from connection notes to transaction notes', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            conn.notes.authUser = 'alice'
            conn.notes.authPasswd = 'secret'
            plugin.hookDataPost((rc) => {
                assert.equal(rc, undefined)
                assert.equal(conn.transaction.notes.authUser, 'alice')
                done()
            }, conn)

}))

        it('copies auth_passwd from connection notes to transaction notes', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            conn.notes.authUser = 'bob'
            conn.notes.authPasswd = 'mypassword'
            plugin.hookDataPost(() => {
                assert.equal(conn.transaction.notes.authPasswd, 'mypassword')
                done()
            }, conn)

}))

        it('copies undefined auth values when not set on connection', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            plugin.hookDataPost(() => {
                assert.equal(conn.transaction.notes.authUser, undefined)
                assert.equal(conn.transaction.notes.authPasswd, undefined)
                done()
            }, conn)

}))
    })

    describe('hook_get_mx', () => {
        let plugin

        beforeEach(() => {
            plugin = makePlugin('queue/smtp_bridge')
        })

        it('returns OK with default priority 10 and configured host', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            plugin.cfg.main = { host: 'relay.example.com' }
            const hmail = { todo: { notes: {} } }
            plugin.hookGetMx(
                (rc, mx) => {
                    assert.equal(rc, OK)
                    assert.equal(mx.priority, 10)
                    assert.equal(mx.exchange, 'relay.example.com')
                    done()
                },
                hmail,
                'example.com',
            )

}))

        it('uses configured priority when set', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            plugin.cfg.main = { host: 'relay.example.com', priority: 20 }
            const hmail = { todo: { notes: {} } }
            plugin.hookGetMx(
                (rc, mx) => {
                    assert.equal(rc, OK)
                    assert.equal(mx.priority, 20)
                    done()
                },
                hmail,
                'example.com',
            )

}))

        it('passes auth_type from config', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            plugin.cfg.main = { host: 'relay.example.com', authType: 'PLAIN' }
            const hmail = { todo: { notes: {} } }
            plugin.hookGetMx(
                (rc, mx) => {
                    assert.equal(rc, OK)
                    assert.equal(mx.authType, 'PLAIN')
                    done()
                },
                hmail,
                'example.com',
            )

}))

        it('passes port from config', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            plugin.cfg.main = { host: 'relay.example.com', port: '587' }
            const hmail = { todo: { notes: {} } }
            plugin.hookGetMx(
                (rc, mx) => {
                    assert.equal(rc, OK)
                    assert.equal(mx.port, '587')
                    done()
                },
                hmail,
                'example.com',
            )

}))

        it('passes auth_user and auth_pass from hmail notes', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            plugin.cfg.main = { host: 'relay.example.com' }
            const hmail = { todo: { notes: { authUser: 'alice', authPasswd: 'secret' } } }
            plugin.hookGetMx(
                (rc, mx) => {
                    assert.equal(rc, OK)
                    assert.equal(mx.authUser, 'alice')
                    assert.equal(mx.authPass, 'secret')
                    done()
                },
                hmail,
                'example.com',
            )

}))

        it('sets port null and auth_type null when not configured', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            plugin.cfg.main = { host: 'relay.example.com' }
            const hmail = { todo: { notes: {} } }
            plugin.hookGetMx(
                (rc, mx) => {
                    assert.equal(rc, OK)
                    assert.equal(mx.port, null)
                    assert.equal(mx.authType, null)
                    done()
                },
                hmail,
                'example.com',
            )

}))
    })
})
