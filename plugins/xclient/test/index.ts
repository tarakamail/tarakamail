import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, next_hook as NEXT_HOOK, ok as OK } from '@tarakamail/constants'
import assert from 'node:assert/strict'
import { describe, it, beforeEach } from 'vitest'
import { makeConnection, makePlugin } from '@tarakamail/test-fixtures'

const state = {}
'use strict'


const _set_up = () => {
    state.plugin = makePlugin('xclient', { register: false })
    state.connection = makeConnection()
    state.connection.capabilities = []
}

describe('xclient', () => {
    beforeEach(_set_up)

    describe('hook_capabilities', () => {
        const cases = [
            { desc: 'adds XCLIENT for loopback IPv4 (127.0.0.1)', ip: '127.0.0.1', expected: true },
            { desc: 'adds XCLIENT for loopback IPv6 (::1)', ip: '::1', expected: true },
            { desc: 'does not add XCLIENT for non-loopback IP', ip: '10.0.0.1', expected: false },
        ]

        for (const { desc, ip, expected } of cases) {
            it(desc, async () => {
                state.connection.remote.ip = ip
                await new Promise((resolve) => state.plugin.hook_capabilities(resolve, state.connection))
                const hasXclient = state.connection.capabilities.some((c) => c.startsWith('XCLIENT'))
                assert.equal(hasXclient, expected)
            })
        }
    })

    describe('hook_unrecognized_command', () => {
        const callHook = (params) =>
            new Promise((resolve) => {
                state.plugin.hook_unrecognized_command((code) => resolve(code), state.connection, params)
            })

        const cases = [
            {
                desc: 'ignores non-XCLIENT commands',
                params: ['EHLO', 'example.com'],
                check: (code) => assert.equal(code, undefined),
            },
            {
                desc: 'denies XCLIENT when transaction is in progress',
                setup: () => {
                    state.connection = makeConnection({ withTxn: true })
                    state.connection.capabilities = []
                },
                params: ['XCLIENT', 'ADDR=127.0.0.1'],
                check: (code) => assert.equal(code, DENY),
            },
            {
                desc: 'denies XCLIENT from disallowed IP',
                setup: () => {
                    state.connection.remote.ip = '10.0.0.1'
                },
                params: ['XCLIENT', 'ADDR=127.0.0.2'],
                check: (code) => assert.equal(code, DENY),
            },
            {
                desc: 'denies XCLIENT with no valid IP address',
                setup: () => {
                    state.connection.remote.ip = '127.0.0.1'
                },
                params: ['XCLIENT', 'NAME=example.com'],
                check: (code) => assert.equal(code, DENY),
            },
            {
                desc: 'accepts XCLIENT with valid IPv4 ADDR from allowed host',
                setup: () => {
                    state.connection.remote.ip = '127.0.0.1'
                },
                params: ['XCLIENT', 'ADDR=1.2.3.4'],
                check: (code) => assert.ok(code === NEXT_HOOK || code === undefined),
            },
            {
                desc: 'accepts XCLIENT with valid IPv6 ADDR from allowed host',
                setup: () => {
                    state.connection.remote.ip = '127.0.0.1'
                },
                params: ['XCLIENT', 'ADDR=IPV6:2001:db8::1'],
                check: (code) => assert.ok(code === NEXT_HOOK || code === undefined),
            },
            {
                desc: 'accepts XCLIENT with ADDR and NAME, skipping rdns lookup',
                setup: () => {
                    state.connection.remote.ip = '127.0.0.1'
                },
                params: ['XCLIENT', 'ADDR=1.2.3.4 NAME=example.com'],
                check: (code) => assert.equal(code, NEXT_HOOK),
            },
        ]

        for (const { desc, setup, params, check } of cases) {
            it(desc, async () => {
                if (setup) setup()
                const code = await callHook(params)
                check(code)
            })
        }
    })

    describe('DESTPORT type', () => {
        it('stores local.port as an integer (587/465 auth check)', async () => {
            state.connection.remote.ip = '127.0.0.1'
            await new Promise((resolve) => {
                state.plugin.hook_unrecognized_command(() => resolve(), state.connection, [
                    'XCLIENT',
                    'ADDR=1.2.3.4 DESTPORT=587',
                ])
            })
            assert.strictEqual(state.connection.local.port, 587)
            assert.equal(typeof state.connection.local.port, 'number')
        })
    })
})
