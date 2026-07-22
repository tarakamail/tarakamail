import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'
import assert from 'node:assert'
import path from 'node:path'
import tlsSocket from '@tarakamail/core/tls-socket'
import { describe, it, beforeEach, afterEach, beforeAll } from 'vitest'
import { makeConnection, makePlugin } from '@tarakamail/test-fixtures'
import constants from '@tarakamail/core/constants'
import config from '@tarakamail/config'
const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

'use strict'



describe('queue/smtp_proxy', () => {
    let plugin, conn

    beforeEach(() => {
        plugin = makePlugin('queue/smtp_proxy', { register: false })
        plugin.loadSmtpProxyIni()
        conn = makeConnection({ withTxn: true })
    })

    describe('hook_rset', () => {
        it('calls next() when no smtp_client in notes', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            plugin.hookRset((rc) => {
                assert.equal(rc, undefined)
                done()
            }, conn)

}))

        it('releases smtp_client and calls next() when smtp_client exists', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            let released = false
            conn.notes.smtpClient = {
                release: () => {
                    released = true
                },
            }
            plugin.hookRset(() => {
                assert.equal(released, true)
                assert.equal(conn.notes.smtpClient, undefined)
                done()
            }, conn)

}))
    })

    describe('hook_quit', () => {
        it('calls next() when no smtp_client in notes', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            plugin.hookQuit((rc) => {
                assert.equal(rc, undefined)
                done()
            }, conn)

}))

        it('is the same function as hook_rset', () => {
            assert.equal(plugin.hookRset, plugin.hookQuit)
        })
    })

    describe('hook_disconnect', () => {
        it('calls next() when no smtp_client in notes', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            plugin.hookDisconnect((rc) => {
                assert.equal(rc, undefined)
                done()
            }, conn)

}))

        it('releases and calls next when smtp_client exists', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            let released = false
            let callNextCalled = false
            conn.notes.smtpClient = {
                release: () => {
                    released = true
                },
                callNext: () => {
                    callNextCalled = true
                },
            }
            plugin.hookDisconnect(() => {
                assert.equal(released, true)
                assert.equal(callNextCalled, true)
                assert.equal(conn.notes.smtpClient, undefined)
                done()
            }, conn)

}))
    })

    describe('hook_queue', () => {
        it('calls next() when transaction is missing', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            const connNoTxn = makeConnection()
            plugin.hookQueue((rc) => {
                assert.equal(rc, undefined)
                done()
            }, connNoTxn)

}))

        it('calls next() when smtp_client is not in notes', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            plugin.hookQueue((rc) => {
                assert.equal(rc, undefined)
                done()
            }, conn)

}))
    })

    describe('tls_options', () => {
        let origTlsConfig, origTlsCfg

        beforeEach(() => {
            origTlsConfig = tlsSocket.config
            origTlsCfg = tlsSocket.cfg
            tlsSocket.config = config.moduleConfig(__dirname)
            tlsSocket.cfg = undefined
            // re-derive with test/config in scope
            plugin.loadSmtpProxyIni()
        })

        afterEach(() => {
            tlsSocket.config = origTlsConfig
            tlsSocket.cfg = origTlsCfg
        })

        it('populates tls_options from tls.ini [main]', () => {
            assert.ok(plugin.tlsOptions)
            assert.equal(plugin.tlsOptions.rejectUnauthorized, false)
            assert.equal(plugin.tlsOptions.minVersion, 'TLSv1')
            assert.ok(plugin.tlsOptions.ciphers)
            assert.ok(Array.isArray(plugin.tlsOptions.noTlsHosts))
            assert.ok(Array.isArray(plugin.tlsOptions.forceTlsHosts))
        })

        it('reload re-derives tls_options', () => {
            const first = plugin.tlsOptions
            plugin.loadSmtpProxyIni()
            assert.ok(plugin.tlsOptions)
            assert.notEqual(plugin.tlsOptions, first)
        })
    })
})
