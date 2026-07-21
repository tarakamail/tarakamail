import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/constants'
import assert from 'node:assert/strict'
import fixtures from '@tarakamail/test-fixtures'
import { describe, it, beforeEach } from 'vitest'
import { Address } from '@tarakamail/email-address'
import constants from '@tarakamail/constants'

const state = {}
'use strict'


const { assertResult, makeConnection, makePlugin } = fixtures
const _set_up = () => {
    state.plugin = makePlugin('rcpt_to.in_host_list', { register: false })
    state.plugin.inherits('rcpt_to.host_list_base')
    state.plugin.cfg = {}
    state.plugin.host_list = {}

    state.connection = makeConnection({ withTxn: true })
}

describe('in_host_list', () => {
    beforeEach(_set_up)

    it('miss', () => {
        assert.equal(state.plugin.in_host_list('test.com'), false)
    })

    it('hit', () => {
        state.plugin.host_list['test.com'] = true
        assert.equal(state.plugin.in_host_list('test.com'), true)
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
            assertResult(state.connection.transaction, 'rcpt_to.in_host_list', 'msg', /^mail_from!local$/)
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
                assertResult(state.connection.transaction, 'rcpt_to.in_host_list', 'pass', /^mail_from$/)
            })
        }
    })

    describe('hook_rcpt', () => {
        beforeEach(_set_up)

        const setRegex = (patterns) => {
            state.plugin.host_list_regex = patterns
            state.plugin.hl_re = new RegExp(`^(?:${patterns.join('|')})$`, 'i')
        }

        const callRcptHook = (addr) =>
            new Promise((resolve) => {
                state.plugin.hook_rcpt((rc, msg) => resolve({ rc, msg }), state.connection, [new Address(addr)])
            })

        it('missing txn: does not call next (returns early)', () => {
            // When transaction is missing the plugin returns without calling next()
            delete state.connection.transaction
            let nextCalled = false
            state.plugin.hook_rcpt(
                () => {
                    nextCalled = true
                },
                state.connection,
                [new Address('test@test.com')],
            )
            assert.equal(nextCalled, false)
        })

        const cases = [
            {
                desc: 'hit list',
                setup: () => {
                    state.plugin.host_list = { 'test.com': true }
                },
                addr: 'test@test.com',
                expectedRC: OK,
            },
            {
                desc: 'miss list',
                setup: () => {
                    state.plugin.host_list = { 'miss.com': true }
                },
                addr: 'test@test.com',
                expectedRC: undefined,
            },
            {
                desc: 'hit regex, exact',
                setup: () => setRegex(['test.com']),
                addr: 'test@test.com',
                expectedRC: OK,
            },
            {
                desc: 'hit regex, pattern',
                setup: () => setRegex(['.est.com']),
                addr: 'test@test.com',
                expectedRC: OK,
            },
            {
                desc: 'miss regex, pattern',
                setup: () => setRegex(['a.est.com']),
                addr: 'test@test.com',
                expectedRC: undefined,
            },
            {
                desc: 'rcpt miss, relaying to local sender',
                setup: () => {
                    state.connection.relaying = true
                    state.connection.transaction.notes = { local_sender: true }
                },
                addr: 'test@test.com',
                expectedRC: OK,
            },
        ]

        for (const { desc, setup, addr, expectedRC } of cases) {
            it(desc, async () => {
                setup()
                const { rc, msg } = await callRcptHook(addr)
                assert.equal(rc, expectedRC)
                assert.equal(msg, undefined)
            })
        }
    })
})
