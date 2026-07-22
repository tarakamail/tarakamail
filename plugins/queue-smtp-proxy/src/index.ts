import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'

import smtpClientMod from '@tarakamail/outbound/smtp-client'
import tlsSocket from '@tarakamail/core/tls-socket'

'use strict'
// Proxy to an SMTP server
// Opens the connection to the ongoing SMTP server at MAIL FROM time
// and passes back any errors seen on the ongoing server to the
// originating server.


export function register () {
    this.loadSmtpProxyIni()

    if (this.cfg.main.enableOutbound) {
        this.registerHook('queue_outbound', 'hook_queue')
    }
}

export function loadSmtpProxyIni () {
    this.cfg = this.config.get(
        'smtp_proxy.ini',
        {
            booleans: [
                '-main.enable_tls',
                '+main.enable_outbound',
                '+tls.requestCert',
                '+tls.honorCipherOrder',
                '-tls.rejectUnauthorized',
            ],
        },
        () => {
            this.loadSmtpProxyIni()
        },
    )

    // Build backend TLS options from tls.ini [main] + this plugin's [tls] section.
    // Re-derived on every (re)load so SIGHUP picks up edits.
    this.tlsOptions = tlsSocket.loadPluginTlsOptions(this.cfg.tls || {})

    if (this.cfg.main.enableOutbound) {
        this.lognotice('outbound enabled, will default to disabled in Haraka v3 (see #1472)')
    }
}

export function hookMail (next, connection) {
    const c = this.cfg.main
    connection.loginfo(
        this,
        `forwarding to ${c.forwardingHostPool ? 'configured forwarding_host_pool' : `${c.host}:${c.port}`}`,
    )
    smtpClientMod.getClientPlugin(this, connection, c, (err, smtpClient) => {
        connection.notes.smtpClient = smtpClient
        smtpClient.next = next

        smtpClient.on('mail', smtpClient.callNext)
        smtpClient.on('rcpt', smtpClient.callNext)
        smtpClient.on('data', smtpClient.callNext)

        smtpClient.on('dot', () => {
            if (smtpClient.isDeadSender(this, connection)) {
                delete connection.notes.smtpClient
                return
            }

            smtpClient.callNext(OK, smtpClient.response)
            smtpClient.release()
            delete connection.notes.smtpClient
        })

        smtpClient.on('error', () => {
            delete connection.notes.smtpClient
        })

        smtpClient.on('bad_code', (code) => {
            smtpClient.callNext(code.match(/^4/) ? DENYSOFT : DENY, smtpClient.response.slice())

            if (smtpClient.command !== 'rcpt') {
                // errors are OK for rcpt, but nothing else
                // this can also happen if the destination server
                // times out, but that is okay.
                connection.loginfo(this, 'message denied, proxying failed')
                smtpClient.release()
                delete connection.notes.smtpClient
            }
        })
    })
}

export const hookRcptOk = (next, connection, recipient) => {
    const { smtpClient } = connection.notes
    if (!smtpClient) return next()
    if (smtpClient.isDeadSender(this, connection)) {
        delete connection.notes.smtpClient
        return
    }
    smtpClient.next = next
    smtpClient.sendCommand('RCPT', `TO:${recipient.format(!smtpClient.smtputf8)}`)
}

export const hookData = (next, connection) => {
    const { smtpClient } = connection.notes
    if (!smtpClient) return next()

    if (smtpClient.isDeadSender(this, connection)) {
        delete connection.notes.smtpClient
        return
    }
    smtpClient.next = next
    smtpClient.sendCommand('DATA')
}

export function hookQueue (next, connection) {
    if (!connection?.transaction || !connection?.notes) return next()

    const { smtpClient } = connection.notes
    if (!smtpClient) return next()

    if (smtpClient.isDeadSender(this, connection)) {
        delete connection.notes.smtpClient
        return
    }
    smtpClient.next = next
    smtpClient.startData(connection.transaction.messageStream)
}

export const hookRset = (next, connection) => {
    const { smtpClient } = connection.notes
    if (!smtpClient) return next()
    smtpClient.release()
    delete connection.notes.smtpClient
    next()
}

export const hookQuit = hookRset

export const hookDisconnect = (next, connection) => {
    const { smtpClient } = connection.notes
    if (!smtpClient) return next()
    smtpClient.release()
    delete connection.notes.smtpClient
    smtpClient.callNext()
    next()
}

const plugin = { hookData, hookDisconnect, hookMail, hookQueue, hookQuit, hookRcptOk, hookRset, loadSmtpProxyIni, register }
export default plugin
