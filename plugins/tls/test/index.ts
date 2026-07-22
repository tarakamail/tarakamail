import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'
import assert from 'node:assert/strict'
import path from 'node:path'
import { describe, it, beforeEach } from 'vitest'
import { makeConnection, makePlugin } from '@tarakamail/test-fixtures'
import tlsSocket from '@tarakamail/core/tls-socket'
const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

const state = {}
'use strict'


const _setUp = () => {
    state.plugin = makePlugin('tls', { register: false, configDir: __dirname })
    state.connection = makeConnection()

    // use test/config instead of ./config
    state.plugin.netUtils.config = state.plugin.netUtils.config.moduleConfig(__dirname)
    tlsSocket.config = state.plugin.netUtils.config
    tlsSocket.cfg = undefined

    state.plugin.tlsOpts = {}
}

describe('tls', () => {
    beforeEach(_setUp)

    const methods = ['register', 'upgradeConnection', 'advertiseStarttls', 'emitUpgradeMsg']
    for (const method of methods) {
        it(`has function ${method}`, () => {
            assert.equal(typeof state.plugin[method], 'function')
        })
    }

    describe('register', () => {
        it('with certs, should register hooks', () => {
            state.plugin.register()
            assert.ok(Object.keys(state.plugin.hooks).length)
        })
    })

    describe('emit_upgrade_msg', () => {
        it('should emit a log message', () => {
            assert.equal(
                state.plugin.emitUpgradeMsg(state.connection, true, '', {
                    subject: {
                        CN: 'TLS.subject',
                        O: 'TLS.org',
                    },
                }),
                'secured: verified=true cn="TLS.subject" organization="TLS.org"',
            )
        })

        it('should emit a log message with error', () => {
            assert.equal(
                state.plugin.emitUpgradeMsg(state.connection, true, 'oops', {
                    subject: {
                        CN: 'TLS.subject',
                        O: 'TLS.org',
                    },
                }),
                'secured: verified=true error="oops" cn="TLS.subject" organization="TLS.org"',
            )
        })
    })

    describe('upgrade_connection (STARTTLS injection)', () => {
        // RFC 3207 §4: data pipelined afterAll STARTTLS but beforeAll the TLS
        // handshake must be discarded, not processed on the cleartext channel.
        it('discards pipelined plaintext beforeAll the TLS handshake', () => {
            const c = state.connection
            c.tls = { advertised: true }
            c.notes = {}
            // attacker pipelined an injected command afterAll STARTTLS
            c.currentData = Buffer.from('RCPT TO:<victim@example.com>\r\n')
            let dataAtUpgrade = 'UPGRADE_NOT_CALLED'
            c.client = {
                upgrade() {
                    dataAtUpgrade = c.currentData
                },
            }
            c.respond = () => {} // bypass the real _process_data path
            state.plugin.timeout = 0

            state.plugin.upgradeConnection(() => {}, c, ['STARTTLS'])

            assert.equal(dataAtUpgrade, null, 'buffer cleared beforeAll upgrade()')
            assert.equal(c.currentData, null)
        })
    })
})
