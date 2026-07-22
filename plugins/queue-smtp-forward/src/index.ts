import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'

import url from 'node:url'
import smtpClientMod from '@tarakamail/outbound/smtp-client'
import tlsSocket from '@tarakamail/core/tls-socket'

'use strict'
// Forward to an SMTP server
// Opens the connection to the ongoing SMTP server at queue time
// and passes back any errors seen on the ongoing server to the
// originating server.


export function register () {
    this.loadErrs = []

    this.loadSmtpForwardIni()

    if (this.loadErrs.length > 0) return

    if (this.cfg.main.checkSender) {
        this.registerHook('mail', 'check_sender')
    }

    if (this.cfg.main.checkRecipient) {
        this.registerHook('rcpt', 'check_recipient')
    }

    this.registerHook('queue', 'queue_forward')

    if (this.cfg.main.enableOutbound) {
        // deliver local message via smtp forward when relaying=true
        this.registerHook('queue_outbound', 'queue_forward')
    }

    // may specify more specific [per-domain] outbound routes
    this.registerHook('get_mx', 'get_mx')
}

export function loadSmtpForwardIni () {
    this.cfg = this.config.get(
        'smtp_forward.ini',
        {
            booleans: [
                '-main.enable_tls',
                '-main.enable_outbound',
                'main.one_message_per_rcpt',
                '-main.check_sender',
                '-main.check_recipient',
                '*.enable_tls',
                '*.enable_outbound',
                '+tls.requestCert',
                '+tls.honorCipherOrder',
                '-tls.rejectUnauthorized',
            ],
        },
        () => {
            this.loadSmtpForwardIni()
        },
    )

    // Build backend TLS options from tls.ini [main] + this plugin's [tls] section.
    // Re-derived on every (re)load so SIGHUP picks up edits.
    this.tlsOptions = tlsSocket.loadPluginTlsOptions(this.cfg.tls || {})
}

export function getConfig (conn) {
    if (!conn.transaction) return this.cfg.main

    let dom, address
    if (this.cfg.main.domainSelector === 'mail_from') {
        if (!conn.transaction.mailFrom) return this.cfg.main
        dom = conn.transaction.mailFrom.host
        address = conn.transaction.mailFrom.address
    } else {
        if (!conn.transaction.rcptTo[0]) return this.cfg.main
        dom = conn.transaction.rcptTo[0].host
    }

    if (address && this.cfg[address]) return this.cfg[address]
    if (!dom) return this.cfg.main
    if (!this.cfg[dom]) return this.cfg.main // no specific route

    return this.cfg[dom]
}

export function isOutboundEnabled (domCfg) {
    if ('enableOutbound' in domCfg) return domCfg.enableOutbound // per-domain flag

    return this.cfg.main.enableOutbound // follow the global configuration
}

export function checkSender (next, connection, params) {
    const txn = connection?.transaction
    if (!txn) return

    const email = params[0].address
    if (!email) {
        txn.results.add(this, { skip: 'mail_from.null', emit: true })
        return next()
    }

    const domain = params[0].host.toLowerCase()
    if (!this.cfg[domain]) return next()

    // domain is defined in smtp_forward.ini
    txn.notes.localSender = true

    if (!connection.relaying) {
        txn.results.add(this, { fail: 'mail_from!spoof' })
        return next(DENY, 'Spoofed MAIL FROM')
    }

    txn.results.add(this, { pass: 'mail_from' })
    next()
}

export function setQueue (connection, queueWanted, domain) {
    let domCfg = this.cfg[domain]
    if (domCfg === undefined) domCfg = {}

    if (!queueWanted) queueWanted = domCfg.queue || this.cfg.main.queue
    if (!queueWanted) return true

    let dstHost = domCfg.host || this.cfg.main.host
    if (dstHost) dstHost = `smtp://${dstHost}`

    const notes = connection?.transaction?.notes
    if (!notes) return false
    if (!notes.get('queue.wants')) {
        notes.set('queue.wants', queueWanted)
        if (dstHost) notes.set('queue.next_hop', dstHost)
        return true
    }

    // multiple recipients with same destination
    if (notes.get('queue.wants') === queueWanted) {
        if (!dstHost) return true

        const nextHop = notes.get('queue.next_hop')
        if (!nextHop) return true
        if (nextHop === dstHost) return true
    }

    // multiple recipients with different forward host, soft deny
    return false
}

export function checkRecipient (next, connection, params) {
    const txn = connection?.transaction
    if (!txn) return

    const rcpt = params[0]
    if (!rcpt.host) {
        txn.results.add(this, { skip: 'rcpt!domain' })
        return next()
    }

    if (connection.relaying && txn.notes.localSender) {
        this.setQueue(connection, 'outbound')
        txn.results.add(this, { pass: 'relaying local_sender' })
        return next(OK)
    }

    const domain = rcpt.host.toLowerCase()
    if (this.cfg[domain] !== undefined) {
        if (this.setQueue(connection, 'smtp_forward', domain)) {
            txn.results.add(this, { pass: 'rcpt_to' })
            return next(OK)
        }
        txn.results.add(this, { pass: 'rcpt_to.split' })
        return next(DENYSOFT, 'Split transaction, retry soon')
    }

    // the MAIL FROM domain is not local and neither is the RCPT TO
    // Another RCPT plugin may vouch for this recipient.
    txn.results.add(this, { msg: 'rcpt!local' })
    next()
}

export function auth (cfg, connection, smtpClient) {
    connection.loginfo(this, `Configuring authentication for SMTP server ${cfg.host}:${cfg.port}`)
    smtpClient.on('capabilities', () => {
        connection.loginfo(this, 'capabilities received')

        if ('secured' in smtpClient) {
            connection.loginfo(this, 'secured is pending')
            if (smtpClient.secured === false) {
                connection.loginfo(this, 'Waiting for STARTTLS to complete. AUTH postponed')
                return
            }
        }

        function base64(str) {
            const buffer = Buffer.from(str, 'UTF-8')
            return buffer.toString('base64')
        }

        if (cfg.authType === 'plain') {
            connection.loginfo(this, `Authenticating with AUTH PLAIN ${cfg.authUser}`)
            smtpClient.sendCommand('AUTH', `PLAIN ${base64(`\0${cfg.authUser}\0${cfg.authPass}`)}`)
            return
        }

        if (cfg.authType === 'login') {
            smtpClient.authenticating = true
            smtpClient.authenticated = false

            connection.loginfo(this, `Authenticating with AUTH LOGIN ${cfg.authUser}`)
            smtpClient.sendCommand('AUTH', 'LOGIN')
            smtpClient.on('auth', () => {
                // do nothing
            })
            smtpClient.on('auth_username', () => {
                smtpClient.sendCommand(base64(cfg.authUser))
            })
            smtpClient.on('auth_password', () => {
                smtpClient.sendCommand(base64(cfg.authPass))
            })
        }
    })
}

export function forwardEnabled (conn, domCfg) {
    const qWants = conn.transaction.notes.get('queue.wants')
    if (qWants && qWants !== 'smtp_forward') {
        conn.logdebug(this, `skipping, unwanted (${qWants})`)
        return false
    }

    if (conn.relaying && !this.isOutboundEnabled(domCfg)) {
        conn.logdebug(this, 'skipping, outbound disabled')
        return false
    }

    return true
}

export function queueForward (next, connection) {
    const plugin = this
    if (connection.remote.closed) return
    const txn = connection?.transaction

    const cfg = plugin.getConfig(connection)
    if (!plugin.forwardEnabled(connection, cfg)) return next()

    smtpClientMod.getClientPlugin(plugin, connection, cfg, (err, smtpClient) => {
        smtpClient.next = next

        let rcpt = 0

        if (cfg.authUser) plugin.auth(cfg, connection, smtpClient)

        connection.loginfo(
            plugin,
            `forwarding to ${cfg.forwardingHostPool ? 'host_pool' : `${cfg.host}:${cfg.port}`}`,
        )

        function getRs() {
            return txn?.results ?? connection.results
        }

        function deadSender() {
            if (smtpClient.isDeadSender(plugin, connection)) {
                getRs().add(plugin, { err: 'dead sender' })
                return true
            }
            return false
        }

        function sendRcpt() {
            if (deadSender() || !txn) return
            if (rcpt === txn.rcptTo.length) {
                smtpClient.sendCommand('DATA')
                return
            }
            smtpClient.sendCommand('RCPT', `TO:${txn.rcptTo[rcpt].format(!smtpClient.smtputf8)}`)
            rcpt++
        }

        smtpClient.on('mail', sendRcpt)

        if (cfg.oneMessagePerRcpt) {
            smtpClient.on('rcpt', () => {
                smtpClient.sendCommand('DATA')
            })
        } else {
            smtpClient.on('rcpt', sendRcpt)
        }

        smtpClient.on('data', () => {
            if (deadSender()) return
            smtpClient.startData(txn.messageStream)
        })

        smtpClient.on('dot', () => {
            if (deadSender() || !txn) return

            getRs().add(plugin, { pass: smtpClient.response })
            if (rcpt < txn.rcptTo.length) {
                smtpClient.sendCommand('RSET')
                return
            }
            smtpClient.callNext(OK, smtpClient.response)
            smtpClient.release()
        })

        smtpClient.on('rset', () => {
            if (deadSender() || !txn) return
            smtpClient.sendCommand('MAIL', `FROM:${txn.mailFrom}`)
        })

        smtpClient.on('bad_code', (code, msg) => {
            if (deadSender() || !txn) return
            smtpClient.callNext(code && code[0] === '5' ? DENY : DENYSOFT, msg)
            smtpClient.release()
        })
    })
}

export const getMxNextHop = (nextHop) => {
    // queue.wants && queue.next_hop are mechanisms for fine-grained MX routing.
    // Plugins can specify a queue to perform the delivery as well as a route. A
    // plugin that uses this is qmail-deliverable, which can direct email delivery
    // via smtp_forward, outbound (SMTP), and outbound (LMTP).
    const dest = new url.URL(nextHop)
    const mx = {
        priority: 0,
        port: dest.port || (dest.protocol === 'lmtp:' ? 24 : 25),
        exchange: dest.hostname,
    }
    if (dest.protocol === 'lmtp:') mx.usingLmtp = true
    if (dest.username) {
        mx.authType = 'plain'
        mx.authUser = dest.username
        mx.authPass = dest.password
    }
    return mx
}

export function getMx (next, hmail, domain) {
    const qw = hmail.todo.notes.get('queue.wants')
    if (qw && !['smtp_forward', 'outbound'].includes(qw)) return next()

    if (qw === 'smtp_forward' && hmail.todo.notes.get('queue.next_hop')) {
        return next(OK, this.getMxNextHop(hmail.todo.notes.get('queue.next_hop')))
    }

    const dom =
        this.cfg.main.domainSelector === 'mail_from' ? hmail.todo.mailFrom.host.toLowerCase() : domain.toLowerCase()
    const cfg = this.cfg[dom]

    if (cfg === undefined) {
        this.logdebug(`using DNS MX for: ${domain}`)
        return next()
    }

    const mxOpts = ['authType', 'authUser', 'authPass', 'bind', 'bindHelo', 'usingLmtp']

    const mx = {
        priority: 0,
        exchange: cfg.host || this.cfg.main.host,
        port: cfg.port || this.cfg.main.port || 25,
    }

    // apply auth/mx options
    for (const o of mxOpts) {
        if (cfg[o] === undefined) continue
        mx[o] = this.cfg[dom][o]
    }

    next(OK, mx)
}

const plugin = { auth, checkRecipient, checkSender, forwardEnabled, getConfig, getMx, getMxNextHop, isOutboundEnabled, loadSmtpForwardIni, queueForward, register, setQueue }
export default plugin
