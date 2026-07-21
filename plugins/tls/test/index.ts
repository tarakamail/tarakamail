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
    state.plugin = makePlugin('tls', { register: false, configDir: __dirname })
    state.connection = makeConnection()

    // use test/config instead of ./config
    state.plugin.net_utils.config = state.plugin.net_utils.config.module_config(__dirname)

    state.plugin.tls_opts = {}
}

describe('tls', () => {
    beforeEach(_set_up)

    const methods = ['register', 'upgrade_connection', 'advertise_starttls', 'emit_upgrade_msg']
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
                state.plugin.emit_upgrade_msg(state.connection, true, '', {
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
                state.plugin.emit_upgrade_msg(state.connection, true, 'oops', {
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
        // RFC 3207 §4: data pipelined after STARTTLS but before the TLS
        // handshake must be discarded, not processed on the cleartext channel.
        it('discards pipelined plaintext before the TLS handshake', () => {
            const c = state.connection
            c.tls = { advertised: true }
            c.notes = {}
            // attacker pipelined an injected command after STARTTLS
            c.current_data = Buffer.from('RCPT TO:<victim@example.com>\r\n')
            let dataAtUpgrade = 'UPGRADE_NOT_CALLED'
            c.client = {
                upgrade() {
                    dataAtUpgrade = c.current_data
                },
            }
            c.respond = () => {} // bypass the real _process_data path
            state.plugin.timeout = 0

            state.plugin.upgrade_connection(() => {}, c, ['STARTTLS'])

            assert.equal(dataAtUpgrade, null, 'buffer cleared before upgrade()')
            assert.equal(c.current_data, null)
        })
    })
})


const __cjsDefault = module.exports
export default __cjsDefault
