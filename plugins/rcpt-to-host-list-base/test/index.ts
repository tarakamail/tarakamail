import { createRequire as __createRequire } from 'node:module'
import { fileURLToPath as __fileURLToPath } from 'node:url'
import { dirname as __pathDirname } from 'node:path'
import * as __cjsImport0 from '@tarakamail/email-address'
import * as __cjsImport1 from '@tarakamail/test-fixtures'

const __nativeRequire = __createRequire(import.meta.url)
const require = (specifier) => {
  switch (specifier) {
    case '@tarakamail/email-address': return __cjsImport0.default ?? __cjsImport0
    case '@tarakamail/test-fixtures': return __cjsImport1.default ?? __cjsImport1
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
const { describe, it, beforeEach } = require('node:test')

const { Address } = require('@tarakamail/email-address')
const { assertResult, makeConnection, makePlugin } = require('@tarakamail/test-fixtures')

const _set_up = () => {
    state.plugin = makePlugin('rcpt_to.host_list_base', { register: false })
    state.plugin.cfg = {}
    state.plugin.host_list = {}

    state.connection = makeConnection({ withTxn: true })
}

describe('rcpt_to.host_list_base', () => {
    describe('in_host_list', () => {
        beforeEach(_set_up)

        it('miss', () => {
            assert.equal(false, state.plugin.in_host_list('test.com'))
        })

        it('hit', () => {
            state.plugin.host_list['test.com'] = true
            assert.equal(true, state.plugin.in_host_list('test.com'))
        })
    })

    describe('in_host_regex', () => {
        beforeEach(_set_up)

        const setRegex = (patterns) => {
            state.plugin.host_list_regex = patterns
            state.plugin.hl_re = new RegExp(`^(?:${patterns.join('|')})$`, 'i')
        }

        it('returns false when hl_re is not set', () => {
            assert.equal(state.plugin.in_host_regex('test.com'), false)
        })

        const cases = [
            { desc: 'miss', patterns: ['miss.com'], domain: 'test.com', expected: false },
            { desc: 'exact hit', patterns: ['test.com'], domain: 'test.com', expected: true },
            { desc: 're hit', patterns: ['.*est.com'], domain: 'test.com', expected: true },
        ]
        for (const { desc, patterns, domain, expected } of cases) {
            it(desc, () => {
                setRegex(patterns)
                assert.equal(state.plugin.in_host_regex(domain), expected)
            })
        }
    })

    describe('hook_mail', () => {
        beforeEach(_set_up)

        const setRegex = (patterns) => {
            state.plugin.host_list_regex = patterns
            state.plugin.hl_re = new RegExp(`^(?:${patterns.join('|')})$`, 'i')
        }

        const callMailHook = (addr) =>
            new Promise((resolve) => {
                state.plugin.hook_mail((rc, msg) => resolve({ rc, msg }), state.connection, [new Address(addr)])
            })

        it('null sender always passes when relaying', async () => {
            state.connection.relaying = true
            const { rc, msg } = await callMailHook('<>')
            assert.equal(rc, undefined)
            assert.equal(msg, undefined)
        })

        it('miss: records mail_from!local in results', async () => {
            state.plugin.host_list = { 'miss.com': true }
            const { rc, msg } = await callMailHook('<user@example.com>')
            assert.equal(rc, undefined)
            assert.equal(msg, undefined)
            assertResult(state.connection.transaction, 'rcpt_to.host_list_base', 'msg', /^mail_from!local$/)
        })

        for (const [desc, setup] of [
            [
                'hit',
                () => {
                    state.plugin.host_list = { 'example.com': true }
                },
            ],
            ['hit, regex, exact', () => setRegex(['example.com'])],
            ['hit, regex, pattern', () => setRegex(['.*mple.com'])],
        ]) {
            it(desc, async () => {
                setup()
                const { rc, msg } = await callMailHook('<user@example.com>')
                assert.equal(rc, undefined)
                assert.equal(msg, undefined)
                assertResult(state.connection.transaction, 'rcpt_to.host_list_base', 'pass', /^mail_from$/)
            })
        }
    })
})


const __cjsDefault = module.exports
export default __cjsDefault
