import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'
const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)
import * as testModule from 'vitest'
import strictModule from 'node:assert/strict'
import cryptoModule from 'node:crypto'
import netModule from 'node:net'
import eventsModule from 'node:events'
import pathModule from 'node:path'
import tlsModule from 'node:tls'
import constantsModule from '@tarakamail/constants'
import net_utilsModule from '@tarakamail/net-utils'
import email_messageModule from '@tarakamail/email-message'
import smtp_clientModule from '../src/smtp_client'
import tlsSocketModule from '../src/tls_socket'
import configModule from '@tarakamail/config'
import serverModule from '../src/server'
import moduleModule from 'node:module'
import clusterModule from 'node:cluster'
import authBasePlugin from '@tarakamail/plugin-auth-base'
import authFlatFilePlugin from '@tarakamail/plugin-auth-flat-file'
import queueDiscardPlugin from '@tarakamail/plugin-queue-discard'
import rcptHostListBasePlugin from '@tarakamail/plugin-rcpt-to-host-list-base'
import rcptInHostListPlugin from '@tarakamail/plugin-rcpt-to-in-host-list'
import tlsPlugin from '@tarakamail/plugin-tls'

const testState = {}

const state = {}
'use strict'

const { describe, it, beforeEach, afterEach } = testModule
const assert = strictModule
const { createHmac } = cryptoModule
const net = netModule
const { once } = eventsModule
const path = pathModule
const tls = tlsModule
const constants = constantsModule
const net_utils = net_utilsModule

const { endpoint } = net_utilsModule
const message = email_messageModule
const { get_client } = smtp_clientModule
const tlsSocket = tlsSocketModule

function fixtureConfig(name) {
    const testRoot = path.resolve('test')
    return configModule.module_config(testRoot, path.resolve('test/fixtures', name))
}

function useHaproxyFixture(server, name) {
    const originalConfig = net_utils.config
    const originalConnectionCfg = server.connection.cfg
    const config = fixtureConfig(name)
    net_utils.config = config
    server.connection.cfg = config.get('connection.ini', { booleans: ['+haproxy.enabled'] })
    return () => {
        net_utils.config = originalConfig
        server.connection.cfg = originalConnectionCfg
    }
}

// ─── CRAM-MD5 helper ──────────────────────────────────────────────────────────

/** Compute a CRAM-MD5 response to a server challenge. */
const cramMd5Response = (user, pass, challenge) => {
    const decoded = Buffer.from(challenge, 'base64').toString()
    const hmac = createHmac('md5', pass).update(decoded).digest('hex')
    return Buffer.from(`${user} ${hmac}`).toString('base64')
}

// ─── Server lifecycle helpers ─────────────────────────────────────────────────

const setupServer = ({ smtps = false } = {}) =>
    new Promise((resolve, reject) => {
        process.env.YES_REALLY_DO_DISCARD = '1'
        process.env.HARAKA_TEST_DIR = path.resolve('test')
        const test_cfg_path = path.resolve('test')

        state.server = serverModule
        state.config = configModule.module_config(test_cfg_path)
        state.server.logger.loglevel = 6
        state.server.config = state.config.module_config(test_cfg_path)
        state.server.plugins.config = state.config.module_config(test_cfg_path)
        delete tlsSocket.certsByHost['*']
        state.server.plugins.set_builtin_plugins({
            tls: async () => tlsPlugin,
            'auth/auth_base': async () => authBasePlugin,
            'auth/flat_file': async () => authFlatFilePlugin,
            'rcpt_to.host_list_base': async () => rcptHostListBasePlugin,
            'rcpt_to.in_host_list': async () => rcptInHostListPlugin,
            'queue/discard': async () => queueDiscardPlugin,
        })

        state.server.load_smtp_ini()
        // Let the OS choose a port. This suite can then run beside any other
        // integration suite without claiming a shared SMTP/SMTPS port.
        state.server.cfg.main.listen = '127.0.0.1:0'
        state.server.cfg.main.smtps_port = smtps ? 0 : -1
        state.getRejectUnauthorized = tlsSocket.get_rejectUnauthorized
        tlsSocket.get_rejectUnauthorized = (rejectUnauthorized, port, configuredPorts) =>
            port === 0 || port === state.port
                ? true
                : state.getRejectUnauthorized(rejectUnauthorized, port, configuredPorts)

        state.server.load_default_tls_config(async () => {
            await state.server.createServer({})

            const startedAt = Date.now()
            const waitForListener = () => {
                const listener = state.server.listeners.at(-1)
                if (listener?.listening) {
                    state.port = listener.address().port
                    if (!smtps) tlsSocket.cfg.main.requireAuthorized = [state.port]
                    resolve()
                    return
                }
                if (Date.now() - startedAt > 5_000) {
                    reject(new Error('SMTP test server did not start'))
                    return
                }
                setTimeout(waitForListener, 25)
            }
            waitForListener()
        })
    })

const tearDownServer = () =>
    new Promise((resolve) => {
        delete process.env.YES_REALLY_DO_DISCARD
        delete process.env.HARAKA_TEST_DIR
        state.server.stopListeners()
        state.server.plugins.registered_hooks = {}
        state.server.plugins.set_builtin_plugins({})
        tlsSocket.get_rejectUnauthorized = state.getRejectUnauthorized
        setTimeout(resolve, 200)
    })

// ─── SMTP session helper ──────────────────────────────────────────────────────

/**
 * Deliver a message via smtp_client and return a Promise that resolves on
 * acceptance (dot event) or rejects on any SMTP error (bad_code event).
 *
 * When `user`/`pass` are provided, CRAM-MD5 authentication is performed
 * before sending the message.
 */
const sendMessage = ({
    host = '127.0.0.1',
    port,
    from = '<test@haraka.local>',
    to = '<discard@haraka.local>',
    user,
    pass,
    body = 'Hello from smtp_client test',
} = {}) =>
    new Promise((resolve, reject) => {
        get_client(
            { notes: {} },
            (client) => {
                let credsSent = false

                client
                    .on('greeting', (cmd) => client.send_command(cmd, host))
                    .on('helo', () => {
                        if (user && !credsSent) {
                            client.authenticating = true
                            client.send_command('AUTH', 'CRAM-MD5')
                        } else {
                            client.send_command('MAIL', `FROM:${from}`)
                        }
                    })
                    .on('auth', () => {
                        if (client.authenticated) {
                            client.send_command('MAIL', `FROM:${from}`)
                        } else if (!credsSent) {
                            credsSent = true
                            const resp = cramMd5Response(user, pass, client.response[0])
                            // Write CRAM-MD5 response directly (no command prefix)
                            client.command = 'auth'
                            client.response = []
                            client.socket.write(`${resp}\r\n`)
                        }
                    })
                    .on('mail', () => client.send_command('RCPT', `TO:${to}`))
                    .on('rcpt', () => client.send_command('DATA'))
                    .on('data', () => {
                        const stream = new message.stream({ main: { spool_after: 1024 } }, 'testId')
                        stream.on('end', () => client.socket.write('.\r\n'))
                        stream.add_line('Subject: test\r\n')
                        stream.add_line('\r\n')
                        stream.add_line(`${body}\r\n`)
                        stream.add_line_end()
                        client.start_data(stream)
                    })
                    .on('dot', () => {
                        client.release()
                        resolve()
                    })
                    .on('bad_code', (code, msg) => {
                        client.release()
                        reject(new Error(`${code} ${msg}`))
                    })
            },
            { host, port, connect_timeout: 5 },
        )
    })

const listen = (server, host = '127.0.0.1') =>
    new Promise((resolve, reject) => {
        server.once('error', reject)
        server.listen(0, host, () => {
            server.removeListener('error', reject)
            resolve()
        })
    })

const close = (server) =>
    new Promise((resolve) => {
        server.close(resolve)
    })

const withTimeout = (promise, ms, msg) =>
    new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(msg)), ms)
        promise.then(
            (result) => {
                clearTimeout(timer)
                resolve(result)
            },
            (err) => {
                clearTimeout(timer)
                reject(err)
            },
        )
    })

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('server', () => {
    // ── get_listen_addrs ──────────────────────────────────────────────────────
    describe('get_listen_addrs', () => {
        beforeEach(() => {
            state.config = configModule
            state.server = serverModule
        })

        const cases = [
            {
                desc: 'IPv4 fully qualified',
                args: [{ listen: '127.0.0.1:25' }],
                expected: ['127.0.0.1:25'],
            },
            {
                desc: 'IPv4, default port',
                args: [{ listen: '127.0.0.1' }],
                expected: ['127.0.0.1:25'],
            },
            {
                desc: 'IPv4, custom port',
                args: [{ listen: '127.0.0.1' }, 250],
                expected: ['127.0.0.1:250'],
            },
            {
                desc: 'IPv6 fully qualified',
                args: [{ listen: '[::1]:25' }],
                expected: ['[::1]:25'],
            },
            {
                desc: 'IPv6, default port',
                args: [{ listen: '[::1]' }],
                expected: ['[::1]:25'],
            },
            {
                desc: 'IPv6, custom port',
                args: [{ listen: '[::1]' }, 250],
                expected: ['[::1]:250'],
            },
            {
                desc: 'IPv4 & IPv6 fully qualified',
                args: [{ listen: '127.0.0.1:25,[::1]:25' }],
                expected: ['127.0.0.1:25', '[::1]:25'],
            },
            {
                desc: 'IPv4 & IPv6, default port',
                args: [{ listen: '127.0.0.1:25,[::1]' }],
                expected: ['127.0.0.1:25', '[::1]:25'],
            },
            {
                desc: 'IPv4 & IPv6, custom port',
                args: [{ listen: '127.0.0.1,[::1]' }, 250],
                expected: ['127.0.0.1:250', '[::1]:250'],
            },
        ]

        for (const { desc, args, expected } of cases) {
            it(desc, () => {
                assert.deepEqual(state.server.get_listen_addrs(...args), expected)
            })
        }
    })

    // ── load_smtp_ini ─────────────────────────────────────────────────────────
    describe('load_smtp_ini', () => {
        beforeEach(() => {
            state.config = configModule
            state.server = serverModule
        })

        it('saves settings to Server.cfg', () => {
            state.server.load_smtp_ini()
            const c = state.server.cfg.main
            assert.notEqual(c.daemonize, undefined)
            assert.notEqual(c.daemon_log_file, undefined)
            assert.notEqual(c.daemon_pid_file, undefined)
        })
    })

    // ── get_smtp_server ───────────────────────────────────────────────────────
    describe('get_smtp_server', () => {
        beforeEach(async () => {
            state.config = configModule.module_config(path.resolve('test'))
            state.server = serverModule
            state.server.config = state.config
            state.server.plugins.config = state.config
            await new Promise((resolve) => {
                state.server.load_default_tls_config(() => setTimeout(resolve, 200))
            })
        })

        it('gets a net server object', async () => {
            const server = await state.server.get_smtp_server(endpoint('0.0.0.0:2501'), 10)
            if (!server) {
                if (process.env.CI) return
                assert.fail('unable to bind to 0.0.0.0:2501')
            }
            assert.ok(server)
            assert.equal(server.has_tls, false)
            const count = await new Promise((res) => server.getConnections((err, n) => res(n)))
            assert.equal(count, 0)
        })

        it('gets a TLS net server object', async () => {
            state.server.cfg.main.smtps_port = 2502
            const server = await state.server.get_smtp_server(endpoint('0.0.0.0:2502'), 10)
            if (!server) {
                if (process.env.CI) return
                assert.fail('unable to bind to 0.0.0.0:2502')
            }
            assert.ok(server)
            assert.equal(server.has_tls, true)
            const count = await new Promise((res) => server.getConnections((err, n) => res(n)))
            assert.equal(count, 0)
        })

        it('accepts PROXY v1 before the SMTPS TLS handshake', async () => {
            const restoreHaproxyConfig = useHaproxyFixture(state.server, 'haproxy_allowed')
            state.server.cfg.main.smtps_port = 0

            // PROXY-before-TLS takes slightly longer than the default 10 ms timeout on Windows,
            // use 50 ms timeout to avoid flaky tests (default is 300000 ms).
            const server = await state.server.get_smtp_server(endpoint('127.0.0.1:0'), 50)
            const tlsErrors = []
            let raw
            let client

            server.on('tlsClientError', (err) => {
                tlsErrors.push(err)
            })

            try {
                await listen(server)

                raw = net.connect(server.address().port, '127.0.0.1')
                await withTimeout(
                    Promise.race([
                        once(raw, 'connect'),
                        once(raw, 'error').then(([err]) => {
                            throw err
                        }),
                    ]),
                    3000,
                    'SMTPS TCP connection timed out',
                )

                raw.write('PROXY TCP4 127.0.0.1 127.0.0.1 42310 465\r\n')
                client = tls.connect({
                    socket: raw,
                    rejectUnauthorized: false,
                    servername: 'localhost',
                })

                await withTimeout(
                    Promise.race([
                        once(client, 'secureConnect'),
                        once(client, 'error').then(([err]) => {
                            throw err
                        }),
                    ]),
                    3000,
                    'SMTPS PROXY handshake timed out',
                )
                const [banner] = await withTimeout(once(client, 'data'), 3000, 'SMTPS PROXY banner timed out')
                assert.match(banner.toString(), /^220 /)
                assert.equal(tlsErrors.length, 0)
            } finally {
                if (client) client.destroy()
                else if (raw) raw.destroy()
                await close(server)
                restoreHaproxyConfig()
            }
        })

        it('accepts direct SMTPS from a PROXY-allowed peer', async () => {
            const restoreHaproxyConfig = useHaproxyFixture(state.server, 'haproxy_allowed')
            state.server.cfg.main.smtps_port = 0

            const server = await state.server.get_smtp_server(endpoint('127.0.0.1:0'), 1000)
            const tlsErrors = []
            let client

            server.on('tlsClientError', (err) => {
                tlsErrors.push(err)
            })

            try {
                await listen(server)

                client = tls.connect({
                    port: server.address().port,
                    host: '127.0.0.1',
                    rejectUnauthorized: false,
                    servername: 'localhost',
                })

                await withTimeout(
                    Promise.race([
                        once(client, 'secureConnect'),
                        once(client, 'error').then(([err]) => {
                            throw err
                        }),
                    ]),
                    3000,
                    'direct SMTPS handshake timed out',
                )
                const [banner] = await withTimeout(once(client, 'data'), 3000, 'direct SMTPS banner timed out')
                assert.match(banner.toString(), /^220 /)
                assert.equal(tlsErrors.length, 0)
            } finally {
                if (client) client.destroy()
                await close(server)
                restoreHaproxyConfig()
            }
        })

        it('preserves TLS server events for SMTPS connections', async () => {
            state.server.cfg.main.smtps_port = 0

            const server = await state.server.get_smtp_server(endpoint('127.0.0.1:0'), 10)
            let ocspRequests = 0
            let first
            let second

            server.tlsServer.on('OCSPRequest', (cert, issuer, cb) => {
                ocspRequests++
                cb()
            })

            try {
                await listen(server)

                first = tls.connect({
                    port: server.address().port,
                    host: '127.0.0.1',
                    rejectUnauthorized: false,
                    requestOCSP: true,
                    servername: 'localhost',
                    maxVersion: 'TLSv1.2',
                })

                await withTimeout(
                    Promise.race([
                        once(first, 'secureConnect'),
                        once(first, 'error').then(([err]) => {
                            throw err
                        }),
                    ]),
                    3000,
                    'first SMTPS handshake timed out',
                )
                const session = first.getSession()
                first.destroy()
                await withTimeout(once(first, 'close'), 3000, 'first SMTPS close timed out')

                second = tls.connect({
                    port: server.address().port,
                    host: '127.0.0.1',
                    rejectUnauthorized: false,
                    requestOCSP: true,
                    servername: 'localhost',
                    maxVersion: 'TLSv1.2',
                    session,
                })

                await withTimeout(
                    Promise.race([
                        once(second, 'secureConnect'),
                        once(second, 'error').then(([err]) => {
                            throw err
                        }),
                    ]),
                    3000,
                    'resumed SMTPS handshake timed out',
                )

                assert.equal(ocspRequests, 1)
                assert.equal(second.isSessionReused(), true)
            } finally {
                if (second) second.destroy()
                if (first) first.destroy()
                await close(server)
            }
        })

        it('uses direct TLS for SMTPS when HAProxy support is disabled', async () => {
            const restoreHaproxyConfig = useHaproxyFixture(state.server, 'haproxy_disabled')
            state.server.cfg.main.smtps_port = 0

            let server
            let client

            try {
                server = await state.server.get_smtp_server(endpoint('127.0.0.1:0'), 10)
                assert.equal(server.tlsServer, undefined)

                await listen(server)

                client = tls.connect({
                    port: server.address().port,
                    host: '127.0.0.1',
                    rejectUnauthorized: false,
                    servername: 'localhost',
                })

                await withTimeout(
                    Promise.race([
                        once(client, 'secureConnect'),
                        once(client, 'error').then(([err]) => {
                            throw err
                        }),
                    ]),
                    3000,
                    'direct TLS fallback handshake timed out',
                )
            } finally {
                if (client) client.destroy()
                if (server) await close(server)
                restoreHaproxyConfig()
            }
        })

        it('accepts direct SMTPS from an untrusted PROXY peer', async () => {
            const restoreHaproxyConfig = useHaproxyFixture(state.server, 'haproxy_untrusted')
            state.server.cfg.main.smtps_port = 0

            const server = await state.server.get_smtp_server(endpoint('127.0.0.1:0'), 10)
            let client

            try {
                await listen(server)

                client = tls.connect({
                    port: server.address().port,
                    host: '127.0.0.1',
                    rejectUnauthorized: false,
                    servername: 'localhost',
                })

                await withTimeout(
                    Promise.race([
                        once(client, 'secureConnect'),
                        once(client, 'error').then(([err]) => {
                            throw err
                        }),
                    ]),
                    3000,
                    'untrusted direct SMTPS handshake timed out',
                )
            } finally {
                if (client) client.destroy()
                await close(server)
                restoreHaproxyConfig()
            }
        })

        it('rejects malformed SMTPS PROXY lines before TLS', async () => {
            const restoreHaproxyConfig = useHaproxyFixture(state.server, 'haproxy_allowed')
            state.server.cfg.main.smtps_port = 0

            const server = await state.server.get_smtp_server(endpoint('127.0.0.1:0'), 10)
            let raw

            try {
                await listen(server)

                raw = net.connect(server.address().port, '127.0.0.1')
                await withTimeout(once(raw, 'connect'), 3000, 'malformed PROXY TCP connection timed out')
                raw.write('PROXY TCP4 nope 127.0.0.1 42310 465\r\n')

                const [response] = await withTimeout(once(raw, 'data'), 3000, 'malformed PROXY response timed out')
                assert.match(response.toString(), /^421 Invalid PROXY format/)
            } finally {
                if (raw) raw.destroy()
                await close(server)
                restoreHaproxyConfig()
            }
        })

        it('rejects oversized SMTPS PROXY lines before TLS', async () => {
            const restoreHaproxyConfig = useHaproxyFixture(state.server, 'haproxy_allowed')
            state.server.cfg.main.smtps_port = 0

            const server = await state.server.get_smtp_server(endpoint('127.0.0.1:0'), 10)
            let raw

            try {
                await listen(server)

                raw = net.connect(server.address().port, '127.0.0.1')
                await withTimeout(once(raw, 'connect'), 3000, 'oversized PROXY TCP connection timed out')
                raw.write(`PROXY ${'x'.repeat(513)}`)

                const [response] = await withTimeout(once(raw, 'data'), 3000, 'oversized PROXY response timed out')
                assert.match(response.toString(), /^421 Invalid PROXY format/)
            } finally {
                if (raw) raw.destroy()
                await close(server)
                restoreHaproxyConfig()
            }
        })

        it('times out waiting for SMTPS PROXY from an allowed peer', async () => {
            const restoreHaproxyConfig = useHaproxyFixture(state.server, 'haproxy_allowed')
            const originalSetTimeout = global.setTimeout
            global.setTimeout = (fn, ms, ...args) => originalSetTimeout(fn, ms === 30 * 1000 ? 20 : ms, ...args)
            state.server.cfg.main.smtps_port = 0

            const server = await state.server.get_smtp_server(endpoint('127.0.0.1:0'), 10)
            let raw

            try {
                await listen(server)

                raw = net.connect(server.address().port, '127.0.0.1')
                await withTimeout(once(raw, 'connect'), 3000, 'PROXY timeout TCP connection timed out')

                const [response] = await withTimeout(once(raw, 'data'), 3000, 'PROXY timeout response timed out')
                assert.match(response.toString(), /^421 PROXY timeout/)
            } finally {
                global.setTimeout = originalSetTimeout
                if (raw) raw.destroy()
                await close(server)
                restoreHaproxyConfig()
            }
        })

        it('accepts byte-by-byte direct SMTPS from a PROXY-allowed peer', async () => {
            const restoreHaproxyConfig = useHaproxyFixture(state.server, 'haproxy_allowed')
            state.server.cfg.main.smtps_port = 0

            const server = await state.server.get_smtp_server(endpoint('127.0.0.1:0'), 1000)
            let raw
            let client

            try {
                await listen(server)

                raw = net.connect(server.address().port, '127.0.0.1')
                await withTimeout(once(raw, 'connect'), 3000, 'fragmented direct SMTPS TCP connection timed out')

                const write = raw.write.bind(raw)
                raw.write = (chunk, encoding, cb) => {
                    if (typeof encoding === 'function') {
                        cb = encoding
                        encoding = undefined
                    }
                    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding)
                    let pos = 0
                    const write_next = () => {
                        if (pos >= buffer.length) {
                            if (cb) cb()
                            return
                        }
                        write(buffer.subarray(pos, pos + 1))
                        pos++
                        setImmediate(write_next)
                    }
                    write_next()
                    return true
                }

                client = tls.connect({
                    socket: raw,
                    rejectUnauthorized: false,
                    servername: 'localhost',
                })

                await withTimeout(
                    Promise.race([
                        once(client, 'secureConnect'),
                        once(client, 'error').then(([err]) => {
                            throw err
                        }),
                    ]),
                    3000,
                    'fragmented direct SMTPS handshake timed out',
                )
                const [banner] = await withTimeout(
                    once(client, 'data'),
                    3000,
                    'fragmented direct SMTPS banner timed out',
                )
                assert.match(banner.toString(), /^220 /)
            } finally {
                if (client) client.destroy()
                else if (raw) raw.destroy()
                await close(server)
                restoreHaproxyConfig()
            }
        })
    })

    // ── get_http_docroot ──────────────────────────────────────────────────────
    describe('get_http_docroot', () => {
        beforeEach(() => {
            state.config = configModule
            state.server = serverModule
        })

        it('gets a fs path', () => {
            assert.ok(state.server.get_http_docroot())
        })
    })

    describe('lifecycle helpers', () => {
        beforeEach(() => {
            state.server = serverModule
            state.server.cfg = state.server.cfg || { main: {} }
            state.server.cfg.main = state.server.cfg.main || {}
        })

        it('init_child_respond OK path starts HTTP listeners', () => {
            let called = 0
            const original = state.server.setup_http_listeners
            state.server.setup_http_listeners = () => {
                called++
            }
            try {
                state.server.init_child_respond(constants.ok)
                assert.equal(called, 1)
            } finally {
                state.server.setup_http_listeners = original
            }
        })

        it('init_child_respond error path kills master and exits', () => {
            process.env.CLUSTER_MASTER_PID = '12345'
            const originalKill = process.kill
            const originalDump = state.server.logger.dump_and_exit
            let killed = null
            let exitCode = null
            process.kill = (pid) => {
                killed = pid
            }
            state.server.logger.dump_and_exit = (code) => {
                exitCode = code
            }
            try {
                state.server.init_child_respond(constants.deny, 'nope')
                assert.equal(killed, '12345')
                assert.equal(exitCode, 1)
            } finally {
                process.kill = originalKill
                state.server.logger.dump_and_exit = originalDump
                delete process.env.CLUSTER_MASTER_PID
            }
        })

        it('listening applies configured uid/gid and marks ready', () => {
            state.server.cfg.main.group = 'staff'
            state.server.cfg.main.user = 'nobody'
            const originalGetGid = process.getgid
            const originalSetGid = process.setgid
            const originalGetUid = process.getuid
            const originalSetUid = process.setuid
            const calls = { setgid: 0, setuid: 0 }
            process.getgid = () => 20
            process.setgid = () => {
                calls.setgid++
            }
            process.getuid = () => 501
            process.setuid = () => {
                calls.setuid++
            }
            try {
                state.server.listening()
                assert.equal(calls.setgid, 1)
                assert.equal(calls.setuid, 1)
                assert.equal(state.server.ready, 1)
            } finally {
                process.getgid = originalGetGid
                process.setgid = originalSetGid
                process.getuid = originalGetUid
                process.setuid = originalSetUid
                delete state.server.cfg.main.group
                delete state.server.cfg.main.user
            }
        })

        it('sendToMaster calls receiveAsMaster when not clustered', () => {
            const originalCluster = state.server.cluster
            const originalReceive = state.server.receiveAsMaster
            const seen = []
            state.server.cluster = null
            state.server.receiveAsMaster = (cmd, params) => {
                seen.push([cmd, params])
            }
            try {
                state.server.sendToMaster('flushQueue', ['example.com'])
                assert.deepEqual(seen[0], ['flushQueue', ['example.com']])
            } finally {
                state.server.cluster = originalCluster
                state.server.receiveAsMaster = originalReceive
            }
        })

        it('receiveAsMaster ignores invalid commands and executes valid ones', () => {
            const errors = []
            const originalLogError = state.server.logerror
            state.server.logerror = (msg) => errors.push(msg)
            state.server._testCommand = (a, b) => {
                state.server.notes.received = [a, b]
            }
            try {
                state.server.receiveAsMaster('notACommand', [])
                assert.equal(errors.length > 0, true)

                state.server.receiveAsMaster('_testCommand', ['x', 'y'])
                assert.deepEqual(state.server.notes.received, ['x', 'y'])
            } finally {
                state.server.logerror = originalLogError
                delete state.server._testCommand
            }
        })
    })

    describe('HTTP helpers', () => {
        beforeEach(() => {
            state.server = serverModule
        })

        it('handle404 serves html/json/text based on request accepts', () => {
            const makeReq = (kind) => ({
                accepts(type) {
                    return type === kind
                },
            })
            const responses = []
            const makeRes = () => ({
                status(code) {
                    responses.push({ code })
                    return this
                },
                sendFile(name, opts) {
                    responses.push({ type: 'html', name, opts })
                },
                send(body) {
                    responses.push({ type: 'body', body })
                },
            })

            state.server.handle404(makeReq('html'), makeRes())
            state.server.handle404(makeReq('json'), makeRes())
            state.server.handle404(makeReq('none'), makeRes())

            assert.equal(responses[0].code, 404)
            assert.equal(responses[1].type, 'html')
            assert.equal(responses[3].type, 'body')
            assert.deepEqual(responses[3].body, { err: 'Not found' })
            assert.equal(responses[5].body, 'Not found!')
        })

        it('init_http_respond logs and returns when ws is unavailable', () => {
            const Module = moduleModule
            const originalRequire = Module.prototype.require
            const originalLogError = state.server.logerror
            const errors = []
            state.server.logerror = (msg) => {
                errors.push(msg)
            }
            state.server.http = { server: {} }
            Module.prototype.require = function (id) {
                if (id === 'ws') throw new Error('ws missing')
                return originalRequire.apply(this, arguments)
            }
            try {
                state.server.init_http_respond()
                assert.equal(errors.length > 0, true)
            } finally {
                Module.prototype.require = originalRequire
                state.server.logerror = originalLogError
            }
        })
    })

    // ── SMTP sessions ─────────────────────────────────────────────────────────
    describe('SMTP sessions', () => {
        beforeEach(async () => setupServer())
        afterEach(async () => tearDownServer())

        it('accepts plain SMTP message', async () => {
            await sendMessage({ port: state.port })
        })

        it('accepts CRAM-MD5 authenticated SMTP', async () => {
            await sendMessage({ port: state.port, user: 'matt', pass: 'goodPass' })
        })

        it('rejects invalid CRAM-MD5 credentials', async () => {
            await assert.rejects(() => sendMessage({ port: state.port, user: 'matt', pass: 'badPass' }), /5\d\d/)
        })

        it('accepts message with custom headers', async () => {
            await sendMessage({
                port: state.port,
                from: '<sender@haraka.local>',
                to: '<discard@haraka.local>',
                body: 'X-Custom: test-value\r\n\r\nBody text',
            })
        })
    })

    // ── requireAuthorized: SMTPS (implicit TLS) ───────────────────────────────
    describe('requireAuthorized_SMTPS', () => {
        beforeEach(async () => setupServer({ smtps: true }))
        afterEach(async () => tearDownServer())

        it('rejects non-validated SMTPS connection', async () => {
            // This server is configured as SMTPS with requireAuthorized.
            // In TLSv1.3 the handshake completes (secureConnect fires), then the server
            // sends a post-handshake "certificate required" alert as a socket error.
            const err = await new Promise((resolve) => {
                const socket = tls.connect({
                    host: '127.0.0.1',
                    port: state.port,
                    rejectUnauthorized: false,
                })
                socket.on('error', resolve)
                // secureConnect may fire before the post-handshake alert; keep waiting.
                socket.on('secureConnect', () => {})
                setTimeout(() => {
                    socket.destroy()
                    resolve(new Error('timeout'))
                }, 3000)
            })
            assert.ok(
                /socket hang up|disconnected before secure TLS|alert certificate required/.test(err.message),
                `unexpected error: ${err.message}`,
            )
        })
    })

    // ── requireAuthorized: STARTTLS ───────────────────────────────────────────
    describe('requireAuthorized_STARTTLS', () => {
        beforeEach(async () => setupServer())
        afterEach(async () => tearDownServer())

        it('rejects non-validated STARTTLS connection', async () => {
            // This is plain SMTP; requireAuthorized enforces mutual TLS on STARTTLS upgrade.
            // In TLSv1.3 secureConnect fires first, then the server sends a post-handshake
            // "certificate required" alert. Use raw sockets to observe the TLS error.
            // (smtp_client's upgrade path silently swallows the post-upgrade error.)
            const err = await new Promise((resolve) => {
                const sock = net.connect({ host: '127.0.0.1', port: state.port })
                let tlsState = 'greeting'
                let buf = ''
                sock.on('data', (d) => {
                    buf += d.toString()
                    for (const line of buf.split('\r\n').slice(0, -1)) {
                        buf = buf.slice(line.length + 2)
                        if (line[3] === '-') continue // multi-line continuation
                        if (tlsState === 'greeting') {
                            sock.write('EHLO test\r\n')
                            tlsState = 'ehlo'
                        } else if (tlsState === 'ehlo') {
                            sock.write('STARTTLS\r\n')
                            tlsState = 'starttls'
                        } else if (tlsState === 'starttls') {
                            tlsState = 'tls'
                            const cleartext = tls.connect({ socket: sock, rejectUnauthorized: false })
                            cleartext.on('secureConnect', () => {})
                            cleartext.on('error', resolve)
                            cleartext.on('close', () => resolve(new Error('closed without error')))
                        }
                    }
                })
                sock.on('error', resolve)
                setTimeout(() => resolve(new Error('timeout')), 3000)
            })
            assert.ok(
                /alert certificate required|socket hang up|disconnected/.test(err.message),
                `unexpected error: ${err.message}`,
            )
        })
    })
})

describe('_graceful (cluster restart)', () => {
    it('actually disconnects workers (queued thunks are invoked)', async () => {
        const cluster = clusterModule
        const Server = serverModule
        Server.cfg = Server.cfg || { main: {} }
        Server.cfg.main = Server.cfg.main || {}
        Server.cfg.main.force_shutdown_timeout = 1

        const saved = {
            cluster: Server.cluster,
            workers: cluster.workers,
            fork: cluster.fork,
            rmAll: cluster.removeAllListeners,
        }

        let disconnected = 0
        const mkWorker = () => ({
            _cbs: {},
            send() {},
            kill() {},
            once(ev, cb) {
                ;(this._cbs[ev] ||= []).push(cb)
            },
            on(ev, cb) {
                ;(this._cbs[ev] ||= []).push(cb)
            },
            _fire(ev) {
                for (const cb of this._cbs[ev] || []) cb()
            },
            disconnect() {
                disconnected++
                setImmediate(() => {
                    this._fire('disconnect')
                    setImmediate(() => this._fire('exit'))
                })
            },
        })

        cluster.workers = { 1: mkWorker() }
        cluster.removeAllListeners = () => {}
        cluster.fork = () => {
            const nw = mkWorker()
            setImmediate(() => nw._fire('listening'))
            return nw
        }
        Server.cluster = cluster

        try {
            await Server._graceful()
            assert.equal(disconnected, 1, 'worker.disconnect() was invoked')
        } finally {
            Server.cluster = saved.cluster
            cluster.workers = saved.workers
            cluster.fork = saved.fork
            cluster.removeAllListeners = saved.rmAll
        }
    })
})
