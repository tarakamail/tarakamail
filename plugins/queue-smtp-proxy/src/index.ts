import { createRequire as __createRequire } from 'node:module'
import { fileURLToPath as __fileURLToPath } from 'node:url'
import { dirname as __pathDirname } from 'node:path'
import * as __cjsImport0 from '@tarakamail/core/smtp_client'
import * as __cjsImport1 from '@tarakamail/core/tls_socket'

const __nativeRequire = __createRequire(import.meta.url)
const require = (specifier) => {
  switch (specifier) {
    case '@tarakamail/core/smtp_client': return __cjsImport0.default ?? __cjsImport0
    case '@tarakamail/core/tls_socket': return __cjsImport1.default ?? __cjsImport1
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
'use strict'
// Proxy to an SMTP server
// Opens the connection to the ongoing SMTP server at MAIL FROM time
// and passes back any errors seen on the ongoing server to the
// originating server.

const smtp_client_mod = require('@tarakamail/core/smtp_client')
const tls_socket = require('@tarakamail/core/tls_socket')

exports.register = function () {
    this.load_smtp_proxy_ini()

    if (this.cfg.main.enable_outbound) {
        this.register_hook('queue_outbound', 'hook_queue')
    }
}

exports.load_smtp_proxy_ini = function () {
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
            this.load_smtp_proxy_ini()
        },
    )

    // Build backend TLS options from tls.ini [main] + this plugin's [tls] section.
    // Re-derived on every (re)load so SIGHUP picks up edits.
    this.tls_options = tls_socket.load_plugin_tls_options(this.cfg.tls || {})

    if (this.cfg.main.enable_outbound) {
        this.lognotice('outbound enabled, will default to disabled in Haraka v3 (see #1472)')
    }
}

exports.hook_mail = function (next, connection) {
    const c = this.cfg.main
    connection.loginfo(
        this,
        `forwarding to ${c.forwarding_host_pool ? 'configured forwarding_host_pool' : `${c.host}:${c.port}`}`,
    )
    smtp_client_mod.get_client_plugin(this, connection, c, (err, smtp_client) => {
        connection.notes.smtp_client = smtp_client
        smtp_client.next = next

        smtp_client.on('mail', smtp_client.call_next)
        smtp_client.on('rcpt', smtp_client.call_next)
        smtp_client.on('data', smtp_client.call_next)

        smtp_client.on('dot', () => {
            if (smtp_client.is_dead_sender(this, connection)) {
                delete connection.notes.smtp_client
                return
            }

            smtp_client.call_next(OK, smtp_client.response)
            smtp_client.release()
            delete connection.notes.smtp_client
        })

        smtp_client.on('error', () => {
            delete connection.notes.smtp_client
        })

        smtp_client.on('bad_code', (code) => {
            smtp_client.call_next(code.match(/^4/) ? DENYSOFT : DENY, smtp_client.response.slice())

            if (smtp_client.command !== 'rcpt') {
                // errors are OK for rcpt, but nothing else
                // this can also happen if the destination server
                // times out, but that is okay.
                connection.loginfo(this, 'message denied, proxying failed')
                smtp_client.release()
                delete connection.notes.smtp_client
            }
        })
    })
}

exports.hook_rcpt_ok = (next, connection, recipient) => {
    const { smtp_client } = connection.notes
    if (!smtp_client) return next()
    if (smtp_client.is_dead_sender(this, connection)) {
        delete connection.notes.smtp_client
        return
    }
    smtp_client.next = next
    smtp_client.send_command('RCPT', `TO:${recipient.format(!smtp_client.smtputf8)}`)
}

exports.hook_data = (next, connection) => {
    const { smtp_client } = connection.notes
    if (!smtp_client) return next()

    if (smtp_client.is_dead_sender(this, connection)) {
        delete connection.notes.smtp_client
        return
    }
    smtp_client.next = next
    smtp_client.send_command('DATA')
}

exports.hook_queue = function (next, connection) {
    if (!connection?.transaction || !connection?.notes) return next()

    const { smtp_client } = connection.notes
    if (!smtp_client) return next()

    if (smtp_client.is_dead_sender(this, connection)) {
        delete connection.notes.smtp_client
        return
    }
    smtp_client.next = next
    smtp_client.start_data(connection.transaction.message_stream)
}

exports.hook_rset = (next, connection) => {
    const { smtp_client } = connection.notes
    if (!smtp_client) return next()
    smtp_client.release()
    delete connection.notes.smtp_client
    next()
}

exports.hook_quit = exports.hook_rset

exports.hook_disconnect = (next, connection) => {
    const { smtp_client } = connection.notes
    if (!smtp_client) return next()
    smtp_client.release()
    delete connection.notes.smtp_client
    smtp_client.call_next()
    next()
}


const __cjsDefault = module.exports
export default __cjsDefault
const __cjsNamed0 = __cjsDefault.hook_data
export { __cjsNamed0 as hook_data }
const __cjsNamed1 = __cjsDefault.hook_disconnect
export { __cjsNamed1 as hook_disconnect }
const __cjsNamed2 = __cjsDefault.hook_mail
export { __cjsNamed2 as hook_mail }
const __cjsNamed3 = __cjsDefault.hook_queue
export { __cjsNamed3 as hook_queue }
const __cjsNamed4 = __cjsDefault.hook_quit
export { __cjsNamed4 as hook_quit }
const __cjsNamed5 = __cjsDefault.hook_rcpt_ok
export { __cjsNamed5 as hook_rcpt_ok }
const __cjsNamed6 = __cjsDefault.hook_rset
export { __cjsNamed6 as hook_rset }
const __cjsNamed7 = __cjsDefault.load_smtp_proxy_ini
export { __cjsNamed7 as load_smtp_proxy_ini }
const __cjsNamed8 = __cjsDefault.register
export { __cjsNamed8 as register }
