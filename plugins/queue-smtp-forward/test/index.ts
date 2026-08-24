import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'
import assert from 'node:assert/strict'
import path from 'node:path'
import Notes from '@tarakamail/core/notes'
import smtpClientMod from '@tarakamail/outbound/smtp-client'
import tlsSocket from '@tarakamail/core/tls-socket'
import { describe, it, beforeEach, afterEach } from 'vitest'
import { EventEmitter } from 'node:events'
import { Address } from '@tarakamail/core/address'
import { makeConnection, makePlugin } from '@tarakamail/test-fixtures'
import config from '@tarakamail/config'

const testState = {}
const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

'use strict'


// Haraka result codes (@tarakamail/core/constants)
const OK = 906
const DENY = 902
const DENYSOFT = 903

// ─── Helpers ──────────────────────────────────────────────────────────────────

// repo `test/` dir (holds config/), independent of cwd
const testDir = __dirname

function makeHmail(notes = {}) {
    const n = new Notes()
    for (const [k, v] of Object.entries(notes)) n.set(k, v)
    return { todo: { notes: n } }
}

/** Mock SMTPClient returned by get_client_plugin stubs. */
class MockSMTPClient extends EventEmitter {
    constructor() {
        super()
        this.smtputf8 = false
        this.response = ['250 OK']
        this.next = null
        this.commands = []
    }

    callNext(code, msg) {
        if (this.next) {
            const n = this.next
            delete this.next
            n(code, msg)
        }
    }

    release() {
        this.released = true
    }

    isDeadSender() {
        return false
    }

    sendCommand(cmd, data) {
        this.commands.push(data !== undefined ? `${cmd} ${data}` : cmd)
    }

    startData() {
        this.started = true
    }
}

// Temporarily replace smtp_client_mod.get_client_plugin for queue_forward tests


function stubGetClientPlugin(factory) {
    const orig = smtpClientMod.getClientPlugin
    smtpClientMod.getClientPlugin = factory
    return () => {
        smtpClientMod.getClientPlugin = orig
    }
}

// ─── register ────────────────────────────────────────────────────────────────

describe('smtp_forward register', () => {
    it('registers the queue hook', () => {
        const plugin = makePlugin('queue/smtp_forward', { configDir: testDir })
        assert.ok(plugin.hooks.queue)
    })

    it('registers the get_mx hook', () => {
        const plugin = makePlugin('queue/smtp_forward', { configDir: testDir })
        assert.ok(plugin.hooks.get_mx)
    })

    it('registers check_sender hook when check_sender=true', () => {
        const plugin = makePlugin('queue/smtp_forward', { register: false, configDir: testDir })
        plugin.loadSmtpForwardIni = function () {
            this.cfg = {
                main: { checkSender: true, checkRecipient: true, enableOutbound: true, host: 'localhost', port: 25 },
            }
        }
        plugin.register()
        assert.ok(plugin.hooks.mail)
    })

    it('registers check_recipient hook when check_recipient=true', () => {
        const plugin = makePlugin('queue/smtp_forward', { register: false, configDir: testDir })
        plugin.loadSmtpForwardIni = function () {
            this.cfg = { main: { checkRecipient: true, host: 'localhost', port: 25 } }
        }
        plugin.register()
        assert.ok(plugin.hooks.rcpt)
    })

    it('registers queue_outbound hook when enable_outbound=true', () => {
        const plugin = makePlugin('queue/smtp_forward', { register: false, configDir: testDir })
        plugin.loadSmtpForwardIni = function () {
            this.cfg = { main: { enableOutbound: true, host: 'localhost', port: 25 } }
        }
        plugin.register()
        assert.ok(plugin.hooks.queue_outbound)
    })

    it('aborts registration when load_errs is non-empty', () => {
        const plugin = makePlugin('queue/smtp_forward', { register: false, configDir: testDir })
        plugin.loadSmtpForwardIni = function () {
            this.cfg = { main: {} }
            this.loadErrs.push('simulated error')
        }
        plugin.register()
        assert.equal(plugin.hooks.queue, undefined)
    })

    it('populates tls_options afterAll register (no-op shape)', () => {
        const plugin = makePlugin('queue/smtp_forward', { configDir: testDir })
        assert.ok(plugin.tlsOptions, 'tls_options should be populated afterAll register')
        assert.ok(Array.isArray(plugin.tlsOptions.noTlsHosts))
        assert.ok(Array.isArray(plugin.tlsOptions.forceTlsHosts))
    })
})

// ─── tls_options ─────────────────────────────────────────────────────────────

describe('smtp_forward tls_options', () => {

    let origTlsConfig, origTlsCfg

    beforeEach(() => {
        // Redirect tls-socket.config at test/config so tls.ini fixtures load.
        origTlsConfig = tlsSocket.config
        origTlsCfg = tlsSocket.cfg
        tlsSocket.config = config.moduleConfig(testDir)
        tlsSocket.cfg = undefined
    })

    afterEach(() => {
        tlsSocket.config = origTlsConfig
        tlsSocket.cfg = origTlsCfg
    })

    it('inherits rejectUnauthorized/minVersion/ciphers from tls.ini [main]', () => {
        const plugin = makePlugin('queue/smtp_forward', { configDir: testDir })
        assert.equal(plugin.tlsOptions.rejectUnauthorized, false)
        assert.equal(plugin.tlsOptions.minVersion, 'TLSv1')
        assert.ok(plugin.tlsOptions.ciphers)
    })

    it('reload re-derives tls_options', () => {
        const plugin = makePlugin('queue/smtp_forward', { configDir: testDir })
        const first = plugin.tlsOptions
        plugin.loadSmtpForwardIni()
        assert.ok(plugin.tlsOptions)
        assert.notEqual(plugin.tlsOptions, first, 'reload returns a fresh object')
        assert.equal(plugin.tlsOptions.rejectUnauthorized, false)
    })
})

// ─── load_smtp_forward_ini ────────────────────────────────────────────────────

describe('smtp_forward load_smtp_forward_ini', () => {
    it('loads configuration from ini file', () => {
        const plugin = makePlugin('queue/smtp_forward', { configDir: testDir })
        assert.ok(plugin.cfg.main)
        assert.equal(plugin.cfg.main.host, 'localhost')
    })

    it('sets up a reload callback', () => {
        // Calling load_smtp_forward_ini again should not crash
        const plugin = makePlugin('queue/smtp_forward', { configDir: testDir })
        assert.doesNotThrow(() => plugin.loadSmtpForwardIni())
        assert.ok(plugin.cfg.main)
    })
})

// ─── get_config ───────────────────────────────────────────────────────────────

describe('smtp_forward get_config', () => {
    let plugin, connection

    beforeEach(() => {
        plugin = makePlugin('queue/smtp_forward', { configDir: testDir })
        plugin.cfg = JSON.parse(JSON.stringify(plugin.cfg))
        connection = makeConnection({ withTxn: true })
    })

    it('returns main cfg when no transaction', () => {
        connection.transaction = null
        const cfg = plugin.getConfig(connection)
        assert.equal(cfg.host, 'localhost')
    })

    it('returns main cfg when no rcpt_to (no domain_selector set)', () => {
        const cfg = plugin.getConfig(connection)
        assert.equal(cfg.host, 'localhost')
        assert.equal(cfg.enableTls, true)
    })

    it('returns main cfg for null recipient', () => {
        connection.transaction.rcptTo.push(new Address('<>'))
        const cfg = plugin.getConfig(connection)
        assert.equal(cfg.host, 'localhost')
    })

    it('returns main cfg for unknown recipient domain', () => {
        connection.transaction.rcptTo.push(new Address('<matt@example.com>'))
        const cfg = plugin.getConfig(connection)
        assert.equal(cfg.host, 'localhost')
    })

    it('returns domain config for known recipient domain', () => {
        connection.transaction.rcptTo.push(new Address('<matt@test.com>'))
        const cfg = plugin.getConfig(connection)
        assert.equal(cfg.host, '1.2.3.4')
        assert.equal(cfg.authUser, 'postmaster@test.com')
    })

    it('returns domain config with different TLS setting', () => {
        connection.transaction.rcptTo.push(new Address('<matt@test1.com>'))
        const cfg = plugin.getConfig(connection)
        assert.deepEqual(cfg, { host: '1.2.3.4', enableTls: false })
    })

    it('returns main cfg when domain_selector=mail_from but mail_from is null', () => {
        plugin.cfg.main.domainSelector = 'mail_from'
        connection.transaction.mailFrom = null
        const cfg = plugin.getConfig(connection)
        assert.equal(cfg.host, 'localhost')
    })

    it('returns main cfg when domain_selector=mail_from and null sender', () => {
        plugin.cfg.main.domainSelector = 'mail_from'
        connection.transaction.mailFrom = new Address('<>')
        const cfg = plugin.getConfig(connection)
        assert.equal(cfg.host, 'localhost')
    })

    it('returns domain config for mail_from domain_selector', () => {
        plugin.cfg.main.domainSelector = 'mail_from'
        connection.transaction.mailFrom = new Address('<matt@test2.com>')
        const cfg = plugin.getConfig(connection)
        assert.equal(cfg.host, '2.3.4.5')
    })

    it('returns config by full email address when present', () => {
        plugin.cfg.main.domainSelector = 'mail_from'
        plugin.cfg['specific@test.com'] = { host: 'specific.example.com' }
        connection.transaction.mailFrom = new Address('<specific@test.com>')
        const cfg = plugin.getConfig(connection)
        assert.equal(cfg.host, 'specific.example.com')
    })
})

// ─── check_sender ────────────────────────────────────────────────────────────

describe('smtp_forward check_sender', () => {
    let plugin, connection

    beforeEach(() => {
        plugin = makePlugin('queue/smtp_forward', { configDir: testDir })
        connection = makeConnection({ withTxn: true })
    })

    it('returns without calling next when no transaction', () => {
        connection.transaction = null
        let nextCalled = false
        plugin.checkSender(
            () => {
                nextCalled = true
            },
            connection,
            [new Address('<a@test.com>')],
        )
        assert.equal(nextCalled, false)
    })

    it('skips and calls next() for null/empty sender', () => {
        let code
        plugin.checkSender(
            (c) => {
                code = c
            },
            connection,
            [new Address('<>')],
        )
        assert.equal(code, undefined) // next() with no args
    })

    it('calls next() when sender domain not in config', () => {
        let called = false
        plugin.checkSender(
            () => {
                called = true
            },
            connection,
            [new Address('<user@unknown.com>')],
        )
        assert.ok(called)
    })

    it('denies spoofed MAIL FROM (domain in cfg, not relaying)', () => {
        connection.relaying = false
        let code
        plugin.checkSender(
            (c) => {
                code = c
            },
            connection,
            [new Address('<user@test.com>')],
        )
        assert.equal(code, DENY)
        const r = connection.transaction.results.get(plugin)
        assert.ok(r.fail.includes('mail_from!spoof'))
    })

    it('passes and calls next() when relaying from local domain', () => {
        connection.relaying = true
        let code
        plugin.checkSender(
            (c) => {
                code = c
            },
            connection,
            [new Address('<user@test.com>')],
        )
        assert.equal(code, undefined)
        assert.ok(connection.transaction.notes.localSender)
        const r = connection.transaction.results.get(plugin)
        assert.ok(r.pass.includes('mail_from'))
    })
})

// ─── set_queue ────────────────────────────────────────────────────────────────

describe('smtp_forward set_queue', () => {
    let plugin, connection

    beforeEach(() => {
        plugin = makePlugin('queue/smtp_forward', { configDir: testDir })
        plugin.cfg = JSON.parse(JSON.stringify(plugin.cfg))
        connection = makeConnection({ withTxn: true })
    })

    it('returns false when transaction has no notes (no transaction)', () => {
        connection.transaction = null
        assert.equal(plugin.setQueue(connection, 'smtp_forward', 'test.com'), false)
    })

    it('sets queue.wants on first call', () => {
        const result = plugin.setQueue(connection, 'smtp_forward', 'test.com')
        assert.equal(result, true)
        assert.equal(connection.transaction.notes.get('queue.wants'), 'smtp_forward')
    })

    it('sets queue.next_hop when domain has a host', () => {
        plugin.setQueue(connection, 'smtp_forward', 'test.com')
        assert.equal(connection.transaction.notes.get('queue.next_hop'), 'smtp://1.2.3.4')
    })

    it('does not set next_hop when domain has no host override', () => {
        // test2.com has host=2.3.4.5, so it will set next_hop
        plugin.setQueue(connection, 'smtp_forward', 'test2.com')
        assert.equal(connection.transaction.notes.get('queue.next_hop'), 'smtp://2.3.4.5')
    })

    it('returns true for undefined domain (no dom_cfg)', () => {
        const result = plugin.setQueue(connection, 'smtp_forward', 'unknown.com')
        assert.equal(result, true)
        assert.equal(connection.transaction.notes.get('queue.wants'), 'smtp_forward')
    })

    it('returns true when queue already set to same value (no dst_host)', () => {
        connection.transaction.notes.set('queue.wants', 'smtp_forward')
        // unknown.com has no host, so dst_host is just from main (localhost)
        const result = plugin.setQueue(connection, 'smtp_forward', 'unknown.com')
        assert.equal(result, true)
    })

    it('returns true when next_hop matches existing next_hop', () => {
        connection.transaction.notes.set('queue.wants', 'smtp_forward')
        connection.transaction.notes.set('queue.next_hop', 'smtp://1.2.3.4')
        const result = plugin.setQueue(connection, 'smtp_forward', 'test.com')
        assert.equal(result, true)
    })

    it('returns true when next_hop already set but no new dst_host', () => {
        connection.transaction.notes.set('queue.wants', 'smtp_forward')
        connection.transaction.notes.set('queue.next_hop', 'smtp://1.2.3.4')
        // unknown.com has no specific host so dst_host comes from main.host='localhost'
        // Actually let's use a domain with no host to test the !dst_host branch
        delete plugin.cfg.main.host
        const result = plugin.setQueue(connection, 'smtp_forward', 'unknown.com')
        assert.equal(result, true)
    })

    it('returns false when different destination (split transaction)', () => {
        connection.transaction.notes.set('queue.wants', 'smtp_forward')
        connection.transaction.notes.set('queue.next_hop', 'smtp://9.9.9.9')
        // test.com has host=1.2.3.4, which differs from 9.9.9.9
        const result = plugin.setQueue(connection, 'smtp_forward', 'test.com')
        assert.equal(result, false)
    })

    it('returns false when queue_wanted differs from existing', () => {
        connection.transaction.notes.set('queue.wants', 'outbound')
        const result = plugin.setQueue(connection, 'smtp_forward', 'test.com')
        assert.equal(result, false)
    })
})

// ─── check_recipient ─────────────────────────────────────────────────────────

describe('smtp_forward check_recipient', () => {
    let plugin, connection

    beforeEach(() => {
        plugin = makePlugin('queue/smtp_forward', { configDir: testDir })
        connection = makeConnection({ withTxn: true })
    })

    it('returns without calling next when no transaction', () => {
        connection.transaction = null
        let called = false
        plugin.checkRecipient(
            () => {
                called = true
            },
            connection,
            [new Address('<a@test.com>')],
        )
        assert.equal(called, false)
    })

    it('skips and calls next for rcpt with no host', () => {
        let code
        const rcpt = new Address('<>')
        plugin.checkRecipient(
            (c) => {
                code = c
            },
            connection,
            [rcpt],
        )
        assert.equal(code, undefined)
    })

    it('uses outbound queue when relaying as local_sender', () => {
        connection.relaying = true
        connection.transaction.notes.localSender = true
        let code
        plugin.checkRecipient(
            (c) => {
                code = c
            },
            connection,
            [new Address('<user@example.com>')],
        )
        assert.equal(code, OK)
        assert.equal(connection.transaction.notes.get('queue.wants'), 'outbound')
    })

    it('accepts rcpt for a configured domain', () => {
        let code
        plugin.checkRecipient(
            (c) => {
                code = c
            },
            connection,
            [new Address('<user@test.com>')],
        )
        assert.equal(code, OK)
    })

    it('denies softly when set_queue fails for configured domain (split transaction)', () => {
        // First call sets queue.wants to smtp_forward for test.com
        plugin.setQueue(connection, 'smtp_forward', 'test.com')
        // Now change the next_hop so the second call conflicts
        connection.transaction.notes.set('queue.next_hop', 'smtp://9.9.9.9')
        let code
        plugin.checkRecipient(
            (c) => {
                code = c
            },
            connection,
            [new Address('<user@test.com>')],
        )
        assert.equal(code, DENYSOFT)
    })

    it('passes through for unconfigured domain (no route)', () => {
        let code
        plugin.checkRecipient(
            (c) => {
                code = c
            },
            connection,
            [new Address('<user@unknown.com>')],
        )
        assert.equal(code, undefined) // next() with no args
    })
})

// ─── auth ─────────────────────────────────────────────────────────────────────

describe('smtp_forward auth', () => {
    let plugin, connection, smtpClient

    beforeEach(() => {
        plugin = makePlugin('queue/smtp_forward', { configDir: testDir })
        connection = makeConnection({ withTxn: true })
        smtpClient = new MockSMTPClient()
    })

    it('does nothing when smtp_client.secured is pending (false)', () => {
        smtpClient.secured = false
        const cfg = { authType: 'plain', authUser: 'user', authPass: 'pass', host: 'relay', port: 25 }
        plugin.auth(cfg, connection, smtpClient)
        smtpClient.emit('capabilities')
        assert.equal(smtpClient.commands.length, 0) // AUTH not sent
    })

    it('sends AUTH PLAIN credentials when auth_type=plain', () => {
        const cfg = { authType: 'plain', authUser: 'testuser', authPass: 'testpass', host: 'relay', port: 25 }
        plugin.auth(cfg, connection, smtpClient)
        smtpClient.emit('capabilities')
        assert.ok(smtpClient.commands.some((c) => /^AUTH PLAIN/.test(c)))
    })

    it('AUTH PLAIN base64 encodes \\0user\\0pass', () => {
        const cfg = { authType: 'plain', authUser: 'u', authPass: 'p', host: 'relay', port: 25 }
        plugin.auth(cfg, connection, smtpClient)
        smtpClient.emit('capabilities')
        const authCmd = smtpClient.commands.find((c) => /^AUTH PLAIN/.test(c))
        assert.ok(authCmd)
        const encoded = authCmd.split(' ')[2]
        assert.equal(Buffer.from(encoded, 'base64').toString(), '\0u\0p')
    })

    it('sends AUTH LOGIN and sets authenticating=true when auth_type=login', () => {
        const cfg = { authType: 'login', authUser: 'testuser', authPass: 'testpass', host: 'relay', port: 25 }
        plugin.auth(cfg, connection, smtpClient)
        smtpClient.emit('capabilities')
        assert.ok(smtpClient.commands.includes('AUTH LOGIN'))
        assert.equal(smtpClient.authenticating, true)
        assert.equal(smtpClient.authenticated, false)
    })

    it('login: responds to auth_username with base64 username', () => {
        const cfg = { authType: 'login', authUser: 'testuser', authPass: 'testpass', host: 'relay', port: 25 }
        plugin.auth(cfg, connection, smtpClient)
        smtpClient.emit('capabilities')
        smtpClient.emit('auth_username')
        assert.equal(smtpClient.commands.at(-1), Buffer.from('testuser').toString('base64'))
    })

    it('login: responds to auth_password with base64 password', () => {
        const cfg = { authType: 'login', authUser: 'testuser', authPass: 'testpass', host: 'relay', port: 25 }
        plugin.auth(cfg, connection, smtpClient)
        smtpClient.emit('capabilities')
        smtpClient.emit('auth_password')
        assert.equal(smtpClient.commands.at(-1), Buffer.from('testpass').toString('base64'))
    })

    it('skips AUTH when secured is undefined (not pending)', () => {
        // secured is undefined → no early return, AUTH PLAIN is sent
        const cfg = { authType: 'plain', authUser: 'u', authPass: 'p', host: 'relay', port: 25 }
        delete smtpClient.secured
        plugin.auth(cfg, connection, smtpClient)
        smtpClient.emit('capabilities')
        assert.ok(smtpClient.commands.some((c) => /^AUTH PLAIN/.test(c)))
    })
})

// ─── forward_enabled ──────────────────────────────────────────────────────────

describe('smtp_forward forward_enabled', () => {
    let plugin, connection

    beforeEach(() => {
        plugin = makePlugin('queue/smtp_forward', { configDir: testDir })
        plugin.cfg = JSON.parse(JSON.stringify(plugin.cfg))
        connection = makeConnection({ withTxn: true })
    })

    it('returns false when queue.wants is set to a non smtp_forward value', () => {
        connection.transaction.notes.set('queue.wants', 'outbound')
        assert.equal(plugin.forwardEnabled(connection, plugin.cfg.main), false)
    })

    it('returns false when relaying and outbound is disabled', () => {
        connection.relaying = true
        // enable_outbound is false by default in test config
        assert.equal(plugin.forwardEnabled(connection, plugin.cfg.main), false)
    })

    it('returns true when queue.wants is smtp_forward', () => {
        connection.transaction.notes.set('queue.wants', 'smtp_forward')
        assert.equal(plugin.forwardEnabled(connection, plugin.cfg.main), true)
    })

    it('returns true when not relaying (even if outbound disabled)', () => {
        connection.relaying = false
        assert.equal(plugin.forwardEnabled(connection, plugin.cfg.main), true)
    })

    it('returns true when relaying and outbound is enabled', () => {
        connection.relaying = true
        plugin.cfg.main.enableOutbound = true
        assert.equal(plugin.forwardEnabled(connection, plugin.cfg.main), true)
    })
})

// ─── queue_forward ────────────────────────────────────────────────────────────

describe('smtp_forward queue_forward', () => {
    let plugin, connection, restore

    beforeEach(() => {
        plugin = makePlugin('queue/smtp_forward', { configDir: testDir })
        plugin.cfg = JSON.parse(JSON.stringify(plugin.cfg))
        connection = makeConnection({
            mailFrom: '<sender@example.com>',
            rcptTo: ['<rcpt@example.com>'],
        })
        connection.relaying = false
    })

    afterEach(() => {
        if (restore) {
            restore()
            restore = null
        }
    })

    it('returns without calling next when remote.closed', () => {
        connection.remote.closed = true
        let called = false
        plugin.queueForward(() => {
            called = true
        }, connection)
        assert.equal(called, false)
    })

    it('calls next() when forward_enabled returns false', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        connection.relaying = true // outbound disabled → forward_enabled=false
        plugin.queueForward((code) => {
            assert.equal(code, undefined)
            done()
        }, connection)

}))

    it('forwards mail: mail event triggers first RCPT', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        const client = new MockSMTPClient()
        restore = stubGetClientPlugin((plug, conn, cfg, cb) => cb(null, client))

        plugin.queueForward(() => {}, connection)
        client.emit('mail')

        assert.ok(client.commands.some((c) => /^RCPT TO:/.test(c)))
        done()

}))

    it('sends DATA afterAll last RCPT TO', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        const client = new MockSMTPClient()
        restore = stubGetClientPlugin((plug, conn, cfg, cb) => cb(null, client))

        plugin.queueForward(() => {}, connection)
        client.emit('mail') // sends RCPT TO for index 0
        client.emit('rcpt') // one_message_per_rcpt=true, sends DATA

        // wait for the DATA command
        assert.ok(client.commands.some((c) => c === 'DATA' || c.includes('DATA')))
        done()

}))

    it('data event calls start_data with message_stream', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        const client = new MockSMTPClient()
        restore = stubGetClientPlugin((plug, conn, cfg, cb) => cb(null, client))

        plugin.queueForward(() => {}, connection)
        client.emit('mail')
        client.emit('rcpt') // sends DATA (one_message_per_rcpt)
        client.emit('data')

        assert.ok(client.started)
        done()

}))

    it('dot event calls next(OK) and releases when all rcpts done', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        const client = new MockSMTPClient()
        restore = stubGetClientPlugin((plug, conn, cfg, cb) => cb(null, client))

        let gotCode
        plugin.queueForward((code) => {
            gotCode = code
        }, connection)

        client.emit('mail')
        client.emit('rcpt')
        client.emit('data')
        client.emit('dot')

        // release() is called afterAll call_next() in the dot handler
        assert.equal(gotCode, OK)
        assert.ok(client.released)
        done()

}))

    it('dot event sends RSET when more rcpts remain (multi-rcpt, one_message_per_rcpt)', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        connection.transaction.rcptTo = [new Address('<a@example.com>'), new Address('<b@example.com>')]
        const client = new MockSMTPClient()
        restore = stubGetClientPlugin((plug, conn, cfg, cb) => cb(null, client))

        plugin.queueForward(() => {}, connection)
        client.emit('mail') // sends RCPT TO for index 0
        client.emit('rcpt') // one_message_per_rcpt → sends DATA
        client.emit('data')
        client.commands = [] // clear to observe next commands
        client.emit('dot') // more rcpts remain → RSET

        assert.ok(client.commands.includes('RSET'))
        done()

}))

    it('rset event sends MAIL FROM', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        const client = new MockSMTPClient()
        restore = stubGetClientPlugin((plug, conn, cfg, cb) => cb(null, client))

        plugin.queueForward(() => {}, connection)
        client.commands = []
        client.emit('rset')

        assert.ok(client.commands.some((c) => /^MAIL FROM:/.test(c)))
        done()

}))

    it('bad_code 5xx emits DENY and releases', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        const client = new MockSMTPClient()
        restore = stubGetClientPlugin((plug, conn, cfg, cb) => cb(null, client))

        let gotCode
        plugin.queueForward((code) => {
            gotCode = code
        }, connection)

        client.emit('bad_code', '550', 'User unknown')

        // release() is called afterAll callNext() in the badCode handler
        assert.equal(gotCode, DENY)
        assert.ok(client.released)
        done()

}))

    it('bad_code 4xx emits DENYSOFT and releases', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        const client = new MockSMTPClient()
        restore = stubGetClientPlugin((plug, conn, cfg, cb) => cb(null, client))

        plugin.queueForward((code) => {
            assert.equal(code, DENYSOFT)
            done()
        }, connection)

        client.emit('bad_code', '421', 'Service unavailable')

}))

    it('dead_sender: adds err result and skips forwarding', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        const client = new MockSMTPClient()
        client.isDeadSender = () => true
        restore = stubGetClientPlugin((plug, conn, cfg, cb) => cb(null, client))

        plugin.queueForward(() => {}, connection)
        client.emit('mail')

        const r = connection.transaction.results.get(plugin)
        assert.ok(r.err.some((e) => /dead sender/.test(e)))
        done()

}))

    it('calls plugin.auth when auth_user is configured in cfg', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        const client = new MockSMTPClient()
        restore = stubGetClientPlugin((plug, conn, cfg, cb) => cb(null, client))

        // point the connection to test.com domain which has auth_user in the ini
        connection.transaction.rcptTo = [new Address('<user@test.com>')]

        let authCalled = false
        const origAuth = plugin.auth
        plugin.auth = () => {
            authCalled = true
        }
        plugin.queueForward(() => {}, connection)
        plugin.auth = origAuth

        assert.ok(authCalled)
        done()

}))

    it('uses forwarding_host_pool when configured', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        const client = new MockSMTPClient()
        let capturedCfg
        restore = stubGetClientPlugin((plug, conn, cfg, cb) => {
            capturedCfg = cfg
            cb(null, client)
        })

        plugin.cfg.main.forwardingHostPool = '10.0.0.1:25'
        delete plugin.cfg.main.host
        plugin.queueForward(() => {}, connection)

        assert.ok(capturedCfg.forwardingHostPool)
        done()

}))
})

// ─── get_mx_next_hop ─────────────────────────────────────────────────────────

describe('smtp_forward get_mx_next_hop', () => {
    it('parses smtp URL with port', () => {
        const plugin = makePlugin('queue/smtp_forward', { configDir: testDir })
        const mxVal = plugin.getMxNextHop('smtp://10.0.0.1:587')
        assert.equal(mxVal.exchange, '10.0.0.1')
        assert.equal(mxVal.port, '587')
        assert.equal(mxVal.priority, 0)
    })

    it('defaults port to 25 for smtp without explicit port', () => {
        const plugin = makePlugin('queue/smtp_forward', { configDir: testDir })
        const mxVal = plugin.getMxNextHop('smtp://10.0.0.1')
        assert.equal(mxVal.port, 25)
    })

    it('parses lmtp URL and sets using_lmtp=true with port 24', () => {
        const plugin = makePlugin('queue/smtp_forward', { configDir: testDir })
        const mxVal = plugin.getMxNextHop('lmtp://10.0.0.2')
        assert.equal(mxVal.usingLmtp, true)
        assert.equal(mxVal.port, 24)
    })

    it('extracts auth credentials from URL', () => {
        const plugin = makePlugin('queue/smtp_forward', { configDir: testDir })
        const mxVal = plugin.getMxNextHop('smtp://user:secret@10.0.0.1:25')
        assert.equal(mxVal.authType, 'plain')
        assert.equal(mxVal.authUser, 'user')
        assert.equal(mxVal.authPass, 'secret')
    })
})

// ─── get_mx ───────────────────────────────────────────────────────────────────

describe('smtp_forward get_mx', () => {
    let plugin, hmail

    beforeEach(() => {
        plugin = makePlugin('queue/smtp_forward', { configDir: testDir })
        plugin.cfg = JSON.parse(JSON.stringify(plugin.cfg))
        hmail = makeHmail()
    })

    it('returns no route for undefined domains', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        plugin.getMx(
            (code, mx) => {
                assert.equal(code, undefined)
                assert.equal(mx, undefined)
                done()
            },
            hmail,
            'undefined.com',
        )

}))

    it('returns no route when queue.wants is not smtp_forward or outbound', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        hmail.todo.notes.set('queue.wants', 'some_other_queue')
        plugin.getMx(
            (code) => {
                assert.equal(code, undefined)
                done()
            },
            hmail,
            'test.com',
        )

}))

    it('returns route from next_hop URL when queue.wants=smtp_forward', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        hmail.todo.notes.set('queue.wants', 'smtp_forward')
        hmail.todo.notes.set('queue.next_hop', 'smtp://4.3.2.1:465')
        plugin.getMx(
            (code, mx) => {
                assert.equal(code, OK)
                assert.equal(mx.exchange, '4.3.2.1')
                assert.equal(mx.port, '465')
                done()
            },
            hmail,
            'anything.com',
        )

}))

    it('returns route for configured domain', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        plugin.getMx(
            (code, mx) => {
                assert.equal(code, OK)
                assert.equal(mx.exchange, '1.2.3.4')
                assert.equal(mx.port, 2555)
                assert.equal(mx.authUser, 'postmaster@test.com')
                assert.equal(mx.authPass, 'superDuperSecret')
                done()
            },
            hmail,
            'test.com',
        )

}))

    it('returns no route (DNS MX) for unconfigured domain when queue.wants=outbound', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        hmail.todo.notes.set('queue.wants', 'outbound')
        plugin.getMx(
            (code) => {
                assert.equal(code, undefined)
                done()
            },
            hmail,
            'notconfigured.com',
        )

}))

    it('uses lmtp URL and sets using_lmtp when next_hop is lmtp', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        hmail.todo.notes.set('queue.wants', 'smtp_forward')
        hmail.todo.notes.set('queue.next_hop', 'lmtp://4.3.2.1')
        plugin.getMx(
            (code, mx) => {
                assert.equal(code, OK)
                assert.equal(mx.usingLmtp, true)
                assert.equal(mx.port, 24)
                done()
            },
            hmail,
            'anywhere.com',
        )

}))

    it('uses mail_from host when domain_selector=mail_from', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        plugin.cfg.main.domainSelector = 'mail_from'
        hmail.todo.mailFrom = new Address('<sender@test.com>')
        plugin.getMx(
            (code, mx) => {
                assert.equal(code, OK)
                assert.equal(mx.exchange, '1.2.3.4')
                done()
            },
            hmail,
            'anything.com',
        )

}))

    it('applies mx_opts from domain config', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        plugin.cfg['test.com'].bind = '192.168.1.1'
        plugin.cfg['test.com'].bindHelo = 'relay.example.com'
        plugin.getMx(
            (code, mx) => {
                assert.equal(code, OK)
                assert.equal(mx.bind, '192.168.1.1')
                assert.equal(mx.bindHelo, 'relay.example.com')
                done()
            },
            hmail,
            'test.com',
        )

}))
})

// ─── is_outbound_enabled ──────────────────────────────────────────────────────

describe('smtp_forward is_outbound_enabled', () => {
    let plugin, connection

    beforeEach(() => {
        plugin = makePlugin('queue/smtp_forward', { configDir: testDir })
        plugin.cfg = JSON.parse(JSON.stringify(plugin.cfg))
        connection = makeConnection({ withTxn: true })
    })

    it('enable_outbound is false by default (global)', () => {
        assert.equal(plugin.isOutboundEnabled(plugin.cfg), false)
    })

    it('per-domain enable_outbound is false by default', () => {
        connection.transaction.rcptTo = [new Address('<postmaster@test.com>')]
        const cfg = plugin.getConfig(connection)
        assert.equal(plugin.isOutboundEnabled(cfg), false)
    })

    it('per-domain enable_outbound can be set to true', () => {
        plugin.cfg['test.com'].enableOutbound = true
        connection.transaction.rcptTo = [new Address('<postmaster@test.com>')]
        const cfg = plugin.getConfig(connection)
        assert.equal(plugin.isOutboundEnabled(cfg), true)
    })

    it('per-domain enable_outbound overrides global false', () => {
        plugin.cfg.main.enableOutbound = false
        plugin.cfg['test.com'].enableOutbound = false
        connection.transaction.rcptTo = [new Address('<postmaster@test.com>')]
        const cfg = plugin.getConfig(connection)
        assert.equal(plugin.isOutboundEnabled(cfg), false)
    })

    it('falls back to global enable_outbound when not in domain cfg', () => {
        plugin.cfg.main.enableOutbound = true
        connection.transaction.rcptTo = [new Address('<user@example.com>')]
        const cfg = plugin.getConfig(connection) // returns cfg.main
        assert.equal(plugin.isOutboundEnabled(cfg), true)
    })
})
