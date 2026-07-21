import { createRequire as __createRequire } from 'node:module'
import { fileURLToPath as __fileURLToPath } from 'node:url'
import { dirname as __pathDirname } from 'node:path'
import * as __cjsImport0 from '../src/connection'
import * as __cjsImport1 from '../src/plugins'
import * as __cjsImport2 from '../src/server'
import * as __cjsImport3 from '@tarakamail/constants'
import * as __cjsImport4 from '@tarakamail/dsn'
import * as __cjsImport5 from '@tarakamail/email-address'

const __nativeRequire = __createRequire(import.meta.url)
const require = (specifier) => {
  switch (specifier) {
    case '../src/connection': return __cjsImport0.default ?? __cjsImport0
    case '../src/plugins': return __cjsImport1.default ?? __cjsImport1
    case '../src/server': return __cjsImport2.default ?? __cjsImport2
    case '@tarakamail/constants': return __cjsImport3.default ?? __cjsImport3
    case '@tarakamail/dsn': return __cjsImport4.default ?? __cjsImport4
    case '@tarakamail/email-address': return __cjsImport5.default ?? __cjsImport5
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

const { describe, it, beforeEach } = require('node:test')
const assert = require('node:assert/strict')

const constants = require('@tarakamail/constants')
const DSN = require('@tarakamail/dsn')
const { Address } = require('@tarakamail/email-address')

const connection = require('../src/connection')
const Server = require('../src/server')

// Expose SMTP result constants as globals (DENY, DENYSOFT, etc.)
constants.import(global)

// ── Helpers ───────────────────────────────────────────────────────────────────

function makeClient(opts = {}) {
    return {
        remotePort: opts.remotePort ?? null,
        remoteAddress: opts.remoteAddress ?? null,
        localPort: opts.localPort ?? null,
        localAddress: opts.localAddress ?? null,
        destroy: () => {},
        pause: () => {},
        resume: () => {},
    }
}

function makeServer(ip = null) {
    return {
        ip_address: ip,
        address() {
            return this.ip_address
        },
    }
}

const setUp = () => {
    state.connection = connection.createConnection(makeClient(), makeServer(), Server.cfg)
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('connection', () => {
    describe('initial properties', () => {
        beforeEach(setUp)

        it('remote object defaults', () => {
            assert.deepEqual(state.connection.remote, {
                ip: null,
                port: null,
                host: null,
                info: null,
                closed: false,
                is_private: false,
                is_local: false,
            })
        })

        it('local object defaults', () => {
            assert.equal(state.connection.local.ip, null)
            assert.equal(state.connection.local.port, null)
            assert.ok(state.connection.local.host, 'local.host is set')
        })

        it('tls object defaults', () => {
            assert.deepEqual(state.connection.tls, {
                enabled: false,
                advertised: false,
                verified: false,
                cipher: {},
            })
        })

        it('hello object defaults', () => {
            assert.equal(state.connection.hello.host, null)
            assert.equal(state.connection.hello.verb, null)
        })

        it('proxy object defaults', () => {
            assert.equal(state.connection.proxy.allowed, false)
            assert.equal(state.connection.proxy.ip, null)
            assert.equal(state.connection.proxy.type, null)
            assert.equal(state.connection.proxy.timer, null)
        })

        it('notes object exists', () => {
            assert.ok(state.connection.notes, 'notes is set')
            assert.equal(typeof state.connection.notes, 'object')
        })

        it('transaction is null', () => {
            assert.equal(state.connection.transaction, null)
        })

        it('capabilities is null', () => {
            assert.equal(state.connection.capabilities, null)
        })

        it('remote.is_private and remote.is_local default to false', () => {
            assert.equal(state.connection.remote.is_private, false)
            assert.equal(state.connection.remote.is_local, false)
        })
    })

    describe('private IP connection', () => {
        beforeEach(() => {
            state.connection = connection.createConnection(
                makeClient({
                    remotePort: 2525,
                    remoteAddress: '172.16.15.1',
                    localPort: 25,
                    localAddress: '172.16.15.254',
                }),
                makeServer('172.16.15.254'),
                Server.cfg,
            )
        })

        it('remote.is_private is true', () => {
            assert.equal(state.connection.remote.is_private, true)
        })

        it('remote.is_local is false', () => {
            assert.equal(state.connection.remote.is_local, false)
        })

        it('remote.port is set', () => {
            assert.equal(state.connection.remote.port, 2525)
        })
    })

    describe('loopback connection', () => {
        beforeEach(() => {
            state.connection = connection.createConnection(
                makeClient({ remotePort: 2525, remoteAddress: '127.0.0.2', localPort: 25, localAddress: '172.0.0.1' }),
                makeServer('127.0.0.1'),
                Server.cfg,
            )
        })

        it('remote.is_private is true', () => {
            assert.equal(state.connection.remote.is_private, true)
        })

        it('remote.is_local is true', () => {
            assert.equal(state.connection.remote.is_local, true)
        })
    })

    describe('get_remote', () => {
        beforeEach(setUp)

        it('formats host and IP', () => {
            state.connection.remote.host = 'a.host.tld'
            state.connection.remote.ip = '172.16.199.198'
            assert.equal(state.connection.get_remote('host'), 'a.host.tld [172.16.199.198]')
        })

        it('falls back to bracketed IP when no host', () => {
            state.connection.remote.ip = '172.16.199.198'
            assert.equal(state.connection.get_remote('host'), '[172.16.199.198]')
        })

        it('DNSERROR suppresses hostname', () => {
            state.connection.remote.host = 'DNSERROR'
            state.connection.remote.ip = '172.16.199.198'
            assert.equal(state.connection.get_remote('host'), '[172.16.199.198]')
        })

        it('NXDOMAIN suppresses hostname', () => {
            state.connection.remote.host = 'NXDOMAIN'
            state.connection.remote.ip = '172.16.199.198'
            assert.equal(state.connection.get_remote('host'), '[172.16.199.198]')
        })
    })

    describe('local.info', () => {
        beforeEach(setUp)

        it('contains Haraka/version', () => {
            assert.match(state.connection.local.info, /Haraka\/\d+\.\d+/)
        })
    })

    describe('get_capabilities', () => {
        beforeEach(setUp)

        it('returns empty array by default', () => {
            assert.deepEqual(state.connection.get_capabilities(), [])
        })
    })

    describe('relaying', () => {
        beforeEach(setUp)

        it('defaults to false', () => {
            assert.equal(state.connection.relaying, false)
        })

        it('set() and get() round-trip on connection', () => {
            state.connection.set('relaying', 'crocodiles')
            assert.equal(state.connection.get('relaying'), 'crocodiles')
            assert.equal(state.connection.relaying, 'crocodiles')
            assert.equal(state.connection._relaying, 'crocodiles')
        })

        it('direct assignment round-trips', () => {
            state.connection.relaying = 'alligators'
            assert.equal(state.connection.get('relaying'), 'alligators')
            assert.equal(state.connection._relaying, 'alligators')
        })

        it('set() with a transaction updates txn, not connection', () => {
            state.connection.transaction = {}
            state.connection.set('relaying', 'txn-only')
            assert.equal(state.connection.get('relaying'), 'txn-only')
            assert.equal(state.connection._relaying, false)
            assert.equal(state.connection.transaction._relaying, 'txn-only')
        })
    })

    describe('get / set', () => {
        beforeEach(setUp)

        it('sets and gets a single-level property', () => {
            state.connection.set('encoding', true)
            assert.ok(state.connection.encoding)
            assert.ok(state.connection.get('encoding'))
        })

        it('sets and gets a two-level property', () => {
            state.connection.set('local.host', 'test')
            assert.equal(state.connection.local.host, 'test')
            assert.equal(state.connection.get('local.host'), 'test')
        })

        it('sets and gets a three-level property', () => {
            state.connection.set('some.fine.example', true)
            assert.ok(state.connection.some.fine.example)
            assert.ok(state.connection.get('some.fine.example'))
        })

        it('sets hello.verb via set()', () => {
            state.connection.set('hello', 'verb', 'EHLO')
            assert.equal(state.connection.hello.verb, 'EHLO')
        })

        it('sets proxy fields via set()', () => {
            state.connection.set('proxy', 'ip', '172.16.15.1')
            state.connection.set('proxy', 'type', 'haproxy')
            state.connection.set('proxy', 'allowed', true)
            assert.equal(state.connection.proxy.ip, '172.16.15.1')
            assert.equal(state.connection.proxy.type, 'haproxy')
            assert.equal(state.connection.proxy.allowed, true)
        })

        it('has normalised connection properties after set()', () => {
            state.connection.set('remote', 'ip', '172.16.15.1')
            state.connection.set('hello', 'verb', 'EHLO')
            state.connection.set('tls', 'enabled', true)
            assert.equal(state.connection.remote.ip, '172.16.15.1')
            assert.equal(state.connection.remote.port, null)
            assert.equal(state.connection.hello.verb, 'EHLO')
            assert.equal(state.connection.hello.host, null)
            assert.equal(state.connection.tls.enabled, true)
        })
    })

    describe('queue_msg', () => {
        beforeEach(setUp)

        it('returns supplied message when given', () => {
            assert.equal(state.connection.queue_msg(1, 'test message'), 'test message')
        })

        it('returns default DENY message', () => {
            assert.equal(state.connection.queue_msg(DENY), 'Message denied')
            assert.equal(state.connection.queue_msg(DENYDISCONNECT), 'Message denied')
        })

        it('returns default DENYSOFT message', () => {
            assert.equal(state.connection.queue_msg(DENYSOFT), 'Message denied temporarily')
            assert.equal(state.connection.queue_msg(DENYSOFTDISCONNECT), 'Message denied temporarily')
        })

        it('returns empty string for unrecognised code', () => {
            assert.equal(state.connection.queue_msg('hello'), '')
        })
    })

    describe('respond', () => {
        beforeEach(setUp)

        it('returns undefined when disconnected', () => {
            state.connection.state = constants.connection.state.DISCONNECTED
            assert.equal(state.connection.respond(200, 'your lucky day'), undefined)
            assert.equal(state.connection.respond(550, 'you are jacked'), undefined)
        })

        it('formats a simple 200 response', () => {
            assert.equal(state.connection.respond(200, 'you may pass Go'), '200 you may pass Go\r\n')
        })

        it('formats a DSN 200 response', () => {
            assert.equal(
                state.connection.respond(200, DSN.create(200, 'you may pass Go')),
                '200 2.0.0 you may pass Go\r\n',
            )
        })

        it('DSN overrides response code', () => {
            assert.equal(
                state.connection.respond(450, DSN.create(550, 'This domain is not in use')),
                '550 5.0.0 This domain is not in use\r\n',
            )
        })

        it('DSN addr_bad_dest_system (5.1.2)', () => {
            assert.equal(
                state.connection.respond(550, DSN.addr_bad_dest_system('Domain not in use', 550)),
                '550 5.1.2 Domain not in use\r\n',
            )
        })

        it('formats multi-line response from array', () => {
            const resp = state.connection.respond(250, ['Hello', 'World'])
            assert.ok(resp.includes('250-Hello\r\n'), 'first line uses dash')
            assert.ok(resp.includes('250 World\r\n'), 'last line uses space')
        })

        it('formats multi-line response from newline-separated string', () => {
            const resp = state.connection.respond(250, 'Hello\nWorld')
            assert.ok(resp.includes('250-Hello\r\n'), 'first line uses dash')
            assert.ok(resp.includes('250 World\r\n'), 'last line uses space')
        })

        it('last_response is updated when client has a write method', () => {
            // When client.write is defined, respond() writes to the socket and
            // stores the formatted buffer in last_response.
            let written = ''
            state.connection.client.write = (buf) => {
                written += buf
            }
            state.connection.respond(250, 'OK')
            assert.ok(written.includes('250 OK'), 'data written to socket')
            assert.ok(state.connection.last_response.includes('250 OK'), 'last_response updated')
        })
    })

    describe('pause and resume', () => {
        beforeEach(setUp)

        it('restores previous state when still paused at resume', () => {
            state.connection.state = constants.connection.state.PAUSE_SMTP
            state.connection.pause()
            state.connection.resume()
            assert.equal(state.connection.state, constants.connection.state.PAUSE_SMTP)
            assert.equal(state.connection.prev_state, null)
        })

        it('does not overwrite state changed while paused', () => {
            state.connection.state = constants.connection.state.PAUSE_SMTP
            state.connection.pause()
            state.connection.state = constants.connection.state.CMD
            state.connection.resume()
            assert.equal(state.connection.state, constants.connection.state.CMD)
            assert.equal(state.connection.prev_state, null)
        })
    })

    describe('loop_respond', () => {
        beforeEach(setUp)

        it('sets state to LOOP', () => {
            state.connection.loop_respond(554, 'Denied')
            assert.equal(state.connection.state, constants.connection.state.LOOP)
        })

        it('records loop_code and loop_msg', () => {
            state.connection.loop_respond(554, 'Denied')
            assert.equal(state.connection.loop_code, 554)
            assert.equal(state.connection.loop_msg, 'Denied')
        })

        it('does nothing when already disconnecting', () => {
            state.connection.state = constants.connection.state.DISCONNECTING
            state.connection.loop_respond(554, 'Denied')
            assert.equal(state.connection.state, constants.connection.state.DISCONNECTING)
        })
    })

    describe('tran_uuid', () => {
        beforeEach(setUp)

        it('increments tran_count on each call', () => {
            assert.equal(state.connection.tran_count, 0)
            const u1 = state.connection.tran_uuid()
            assert.equal(state.connection.tran_count, 1)
            const u2 = state.connection.tran_uuid()
            assert.equal(state.connection.tran_count, 2)
            assert.notEqual(u1, u2)
        })

        it('formats as <connection-uuid>.<count>', () => {
            const u = state.connection.tran_uuid()
            assert.match(u, new RegExp(`^${state.connection.uuid}\\.1$`))
        })
    })

    describe('issue #3374 — double QUIT prevention', () => {
        beforeEach(setUp)

        it('quit hook fires only once when two QUITs arrive in LOOP state', async () => {
            const conn = state.connection
            conn.loop_respond(554, 'Denied')
            assert.equal(conn.state, constants.connection.state.LOOP)

            let quit_hook_calls = 0
            const plugins = require('../src/plugins')
            const original_run_hooks = plugins.run_hooks
            plugins.run_hooks = (hook, c, params) => {
                if (hook === 'quit') {
                    quit_hook_calls++
                    if (quit_hook_calls === 1) {
                        setTimeout(() => c.quit_respond(constants.ok), 50)
                    }
                    return
                }
                original_run_hooks(hook, c, params)
            }

            conn.process_line(Buffer.from('QUIT\r\n'))
            conn.process_line(Buffer.from('QUIT\r\n'))

            await new Promise((resolve) => {
                setTimeout(() => {
                    plugins.run_hooks = original_run_hooks
                    assert.equal(quit_hook_calls, 1, 'quit hook called exactly once')
                    resolve()
                }, 100)
            })
        })
    })

    describe('queue responses', () => {
        beforeEach(setUp)

        const prepQueueTestConnection = () => {
            const calls = { respond: [], reset: 0, disconnect: 0, queue_ok: 0, results: [] }
            const plugins = require('../src/plugins')
            const originalRunHooks = plugins.run_hooks

            state.connection.transaction = {
                uuid: 'txn-123',
                msg_status: null,
                results: {
                    add(_meta, payload) {
                        calls.results.push(payload)
                    },
                },
            }

            state.connection.respond = (code, msg, cb) => {
                calls.respond.push({ code, msg })
                if (cb) cb()
            }
            state.connection.reset_transaction = (cb) => {
                calls.reset++
                state.connection.transaction = state.connection.transaction || {}
                if (cb) cb()
            }
            state.connection.disconnect = () => {
                calls.disconnect++
            }
            plugins.run_hooks = (hook) => {
                if (hook === 'queue_ok') calls.queue_ok++
            }

            return {
                calls,
                restore() {
                    plugins.run_hooks = originalRunHooks
                },
            }
        }

        it('queue_respond handles denydisconnect and marks message rejected', () => {
            const harness = prepQueueTestConnection()
            try {
                state.connection.queue_respond(constants.denydisconnect)
                assert.equal(harness.calls.respond[0].code, 550)
                assert.equal(state.connection.msg_count.reject, 1)
                assert.equal(state.connection.transaction.msg_status, 'rejected')
                assert.equal(harness.calls.disconnect, 1)
                assert.deepEqual(harness.calls.results[0], { fail: 'Message denied' })
            } finally {
                harness.restore()
            }
        })

        it('queue_respond handles denysoft and resets transaction', () => {
            const harness = prepQueueTestConnection()
            try {
                state.connection.queue_respond(constants.denysoft)
                assert.equal(harness.calls.respond[0].code, 450)
                assert.equal(state.connection.msg_count.tempfail, 1)
                assert.equal(state.connection.transaction.msg_status, 'deferred')
                assert.equal(harness.calls.reset, 1)
                assert.deepEqual(harness.calls.results[0], {
                    fail: 'Message denied temporarily',
                    soft: true,
                })
            } finally {
                harness.restore()
            }
        })

        it('queue_respond handles denysoftdisconnect and disconnects', () => {
            const harness = prepQueueTestConnection()
            try {
                state.connection.queue_respond(constants.denysoftdisconnect)
                assert.equal(harness.calls.respond[0].code, 450)
                assert.equal(state.connection.msg_count.tempfail, 1)
                assert.equal(state.connection.transaction.msg_status, 'deferred')
                assert.equal(harness.calls.disconnect, 1)
            } finally {
                harness.restore()
            }
        })

        it('queue_respond default path returns 451 and resets transaction', () => {
            const harness = prepQueueTestConnection()
            try {
                state.connection.queue_respond(constants.cont)
                assert.equal(harness.calls.respond[0].code, 451)
                assert.equal(state.connection.msg_count.tempfail, 1)
                assert.equal(state.connection.transaction.msg_status, 'deferred')
                assert.equal(harness.calls.reset, 1)
            } finally {
                harness.restore()
            }
        })

        it('queue_ok_respond accepts and resets transaction', () => {
            const harness = prepQueueTestConnection()
            try {
                state.connection.queue_ok_respond(constants.ok, null, 'queued')
                assert.equal(harness.calls.respond[0].code, 250)
                assert.equal(state.connection.msg_count.accept, 1)
                assert.equal(state.connection.transaction.msg_status, 'accepted')
                assert.equal(harness.calls.reset, 1)
            } finally {
                harness.restore()
            }
        })
    })

    describe('smtp command/response branches', () => {
        beforeEach(setUp)

        it('rcpt_respond deny removes recipient and records reject', () => {
            const plugins = require('../src/plugins')
            const originalRunHooks = plugins.run_hooks
            const rcpt = new Address('<to@example.com>')
            const sender = new Address('<from@example.com>')
            const actions = []

            state.connection.transaction = {
                rcpt_to: [rcpt],
                mail_from: sender,
                results: { push() {} },
            }
            state.connection.rcpt_incr = (_rcpt, action) => actions.push(action)
            state.connection.respond = (_code, _msg, cb) => cb && cb()
            plugins.run_hooks = () => {}

            try {
                state.connection.rcpt_respond(constants.deny, 'no')
                assert.equal(actions[0], 'reject')
                assert.equal(state.connection.transaction.rcpt_to.length, 0)
            } finally {
                plugins.run_hooks = originalRunHooks
            }
        })

        it('rcpt_respond ok runs rcpt_ok hook', () => {
            const plugins = require('../src/plugins')
            const originalRunHooks = plugins.run_hooks
            const rcpt = new Address('<to@example.com>')
            const sender = new Address('<from@example.com>')
            const hooks = []

            state.connection.transaction = {
                rcpt_to: [rcpt],
                mail_from: sender,
                results: { push() {} },
            }
            state.connection.respond = (_code, _msg, cb) => cb && cb()
            plugins.run_hooks = (hook) => hooks.push(hook)

            try {
                state.connection.rcpt_respond(constants.ok, 'ok')
                assert.equal(hooks.includes('rcpt_ok'), true)
                assert.equal(state.connection.last_rcpt_msg, 'ok')
            } finally {
                plugins.run_hooks = originalRunHooks
            }
        })

        it('cmd_proxy rejects when not allowed', () => {
            let code
            state.connection.proxy.allowed = false
            state.connection.respond = (c) => {
                code = c
            }
            state.connection.disconnect = () => {}
            state.connection.cmd_proxy('TCP4 1.2.3.4 5.6.7.8 100 25')
            assert.equal(code, 421)
        })

        it('cmd_proxy accepts valid TCP4 proxy line and runs connect_init', () => {
            const plugins = require('../src/plugins')
            const originalRunHooks = plugins.run_hooks
            const hooks = []
            state.connection.proxy.allowed = true
            state.connection.remote.ip = '10.0.0.1'
            state.connection.reset_transaction = (cb) => cb && cb()
            state.connection.respond = () => {}
            plugins.run_hooks = (hook) => hooks.push(hook)

            try {
                state.connection.cmd_proxy('TCP4 1.2.3.4 5.6.7.8 100 25')
                assert.equal(state.connection.proxy.type, 'haproxy')
                assert.equal(state.connection.remote.ip, '1.2.3.4')
                assert.equal(state.connection.local.ip, '5.6.7.8')
                assert.equal(hooks.includes('connect_init'), true)
            } finally {
                plugins.run_hooks = originalRunHooks
            }
        })

        it('cmd_data validates argument/transaction/recipient preconditions', () => {
            const responses = []
            state.connection.respond = (code, msg) => {
                responses.push([code, msg])
            }

            state.connection.cmd_data('unexpected')
            state.connection.cmd_data()
            state.connection.transaction = { rcpt_to: [] }
            state.connection.cmd_data()

            assert.equal(responses[0][0], 501)
            assert.equal(responses[1][0], 503)
            assert.equal(responses[2][0], 503)
        })

        it('cmd_mail strips control chars from invalid address logs', () => {
            const notices = []
            const responses = []
            state.connection.hello.host = 'example.test'
            state.connection.lognotice = (msg) => notices.push(msg)
            state.connection.respond = (code, msg) => {
                responses.push({ code, msg })
            }

            state.connection.cmd_mail('FROM:<mail\x00@example.com>')

            assert.equal(responses[0].code, 501)
            assert.match(responses[0].msg, /^Invalid MAIL FROM address /)
            assert.equal(responses[0].msg.includes('\r'), false)
            assert.equal(responses[0].msg.includes('\n'), false)
            assert.equal(responses[0].msg.includes('\\u0000'), false)
            assert.equal(notices[0], responses[0].msg)
        })

        it('cmd_rcpt strips control chars from invalid address logs', () => {
            const notices = []
            const responses = []
            state.connection.transaction = { mail_from: new Address('<from@example.com>'), rcpt_to: [] }
            state.connection.lognotice = (msg) => notices.push(msg)
            state.connection.respond = (code, msg) => {
                responses.push({ code, msg })
            }

            state.connection.cmd_rcpt('TO:<rcpt\x00@example.com>')

            assert.equal(responses[0].code, 501)
            assert.match(responses[0].msg, /^Invalid RCPT TO address /)
            assert.equal(responses[0].msg.includes('\r'), false)
            assert.equal(responses[0].msg.includes('\n'), false)
            assert.equal(responses[0].msg.includes('\\u0000'), false)
            assert.equal(notices[0], responses[0].msg)
        })

        it('cmd_mail rejects a postel-only address when main.postel is false', () => {
            const responses = []
            state.connection.hello.host = 'example.test'
            state.connection.lognotice = () => {}
            state.connection.respond = (code, msg) => responses.push({ code, msg })

            state.connection.cmd_mail('FROM:<foo@[IPv6:bogus::xyz]>')

            assert.equal(responses[0].code, 501)
            assert.match(responses[0].msg, /^Invalid MAIL FROM address /)
        })

        it('cmd_mail accepts a postel-only address when main.postel is true', () => {
            const responses = []
            let started = false
            state.connection.hello.host = 'example.test'
            state.connection.respond = (code, msg) => responses.push({ code, msg })
            state.connection.init_transaction = () => {
                started = true
            }

            connection.cfg.main.postel = true
            try {
                state.connection.cmd_mail('FROM:<foo@[IPv6:bogus::xyz]>')
            } finally {
                connection.cfg.main.postel = false
            }

            assert.equal(started, true)
            assert.equal(
                responses.some((r) => r.code === 501),
                false,
            )
        })

        it('cmd_rcpt rejects a postel-only address when main.postel is false', () => {
            const responses = []
            state.connection.transaction = {
                mail_from: new Address('<from@example.com>'),
                rcpt_to: [],
            }
            state.connection.lognotice = () => {}
            state.connection.respond = (code, msg) => responses.push({ code, msg })

            state.connection.cmd_rcpt('TO:<foo@[IPv6:bogus::xyz]>')

            assert.equal(responses[0].code, 501)
            assert.match(responses[0].msg, /^Invalid RCPT TO address /)
        })

        it('cmd_rcpt accepts a postel-only address when main.postel is true', () => {
            const plugins = require('../src/plugins')
            const originalRunHooks = plugins.run_hooks
            const responses = []
            state.connection.transaction = {
                mail_from: new Address('<from@example.com>'),
                rcpt_to: [],
            }
            state.connection.respond = (code, msg) => responses.push({ code, msg })
            plugins.run_hooks = () => {}

            connection.cfg.main.postel = true
            try {
                state.connection.cmd_rcpt('TO:<foo@[IPv6:bogus::xyz]>')
            } finally {
                connection.cfg.main.postel = false
                plugins.run_hooks = originalRunHooks
            }

            assert.equal(state.connection.transaction.rcpt_to.length, 1)
            assert.equal(
                responses.some((r) => r.code === 501),
                false,
            )
        })

        it('data_respond denysoftdisconnect disconnects and default enters DATA', () => {
            const responses = []
            let disconnected = 0
            state.connection.transaction = { data_bytes: 5 }
            state.connection.respond = (code, _msg, cb) => {
                responses.push(code)
                if (cb) cb()
            }
            state.connection.disconnect = () => {
                disconnected++
            }

            state.connection.data_respond(constants.denysoftdisconnect, 'tmpfail')
            state.connection.data_respond(constants.ok, 'ok')

            assert.equal(responses[0], 451)
            assert.equal(disconnected, 1)
            assert.equal(responses[1], 354)
            assert.equal(state.connection.state, constants.connection.state.DATA)
            assert.equal(state.connection.transaction.data_bytes, 0)
        })
    })

    describe('header injection', () => {
        beforeEach(setUp)

        it('cmd_helo rejects control chars in the host', () => {
            const r = state.connection.cmd_helo('evil\rINJECTED')
            assert.match(String(r), /^501/)
            assert.equal(state.connection.hello.host, null)
        })

        it('cmd_ehlo rejects control chars in the host', () => {
            const r = state.connection.cmd_ehlo('evil\r\nINJECTED')
            assert.match(String(r), /^501/)
            assert.equal(state.connection.hello.host, null)
        })

        it('auth_results strips CR/LF so it cannot inject a header', () => {
            const out = state.connection.auth_results('auth=fail smtp.auth=evil\r\nInjected-Header: pwned')
            assert.ok(!out.includes('\r\nInjected-Header:'))
            // the only CRLF present is the legitimate folding (;\r\n\t)
            assert.equal(out.replace(/;\r\n\t/g, '').includes('\r'), false)
            assert.equal(out.replace(/;\r\n\t/g, '').includes('\n'), false)
        })
    })
})


const __cjsDefault = module.exports
export default __cjsDefault
