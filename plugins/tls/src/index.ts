import { createRequire as __createRequire } from 'node:module'
import { fileURLToPath as __fileURLToPath } from 'node:url'
import { dirname as __pathDirname } from 'node:path'
import * as __cjsImport0 from '@tarakamail/core/tls_socket'
import * as __cjsImport1 from '@tarakamail/net-utils'

const __nativeRequire = __createRequire(import.meta.url)
const require = (specifier) => {
  switch (specifier) {
    case '@tarakamail/core/tls_socket': return __cjsImport0.default ?? __cjsImport0
    case '@tarakamail/net-utils': return __cjsImport1.default ?? __cjsImport1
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
// TLS is built into Haraka. This plugin conditionally advertises STARTTLS.
// see 'haraka -h tls' for help

/* global server */

const tls_socket = require('@tarakamail/core/tls_socket')

// exported so tests can override config dir
exports.net_utils = require('@tarakamail/net-utils')

exports.register = function () {
    tls_socket.load_tls_ini()

    if (tls_socket.cfg.redis.disable_for_failed_hosts) this.logdebug('Will disable STARTTLS for failing TLS hosts')

    this.register_hook('capabilities', 'advertise_starttls')
    this.register_hook('unrecognized_command', 'upgrade_connection')
}

exports.shutdown = () => {
    if (tls_socket.shutdown) tls_socket.shutdown()
}

exports.advertise_starttls = function (next, connection) {
    // if no TLS setup incomplete/invalid, don't advertise
    if (!tls_socket.tls_valid) {
        this.logerror('no valid TLS config')
        return next()
    }

    /* Caution: do not advertise STARTTLS if already TLS upgraded */
    if (connection.tls.enabled) return next()

    if (this.net_utils.ip_in_list(tls_socket.cfg.no_tls_hosts, connection.remote.ip)) {
        return next()
    }

    function enable_tls() {
        connection.capabilities.push('STARTTLS')
        connection.tls.advertised = true
        next()
    }

    // check if local port is excluded from starttls advertisement
    if (tls_socket.cfg.main.no_starttls_ports.includes(connection.local.port)) return next()

    // exclude port 587 from NO-GO
    if (connection.local.port === 587) return enable_tls()

    if (!tls_socket.cfg.redis || !server.notes.redis) {
        return enable_tls()
    }

    const { redis } = server.notes
    const dbkey = `no_tls|${connection.remote.ip}`

    redis
        .get(dbkey)
        .then((dbr) => {
            if (!dbr) return enable_tls()
            connection.results.add(this, { msg: 'no_tls' })
            next(CONT, 'STARTTLS disabled because previous attempt failed')
        })
        .catch((err) => {
            connection.results.add(this, { err })
            enable_tls()
        })
}

exports.set_notls = function (connection) {
    if (!tls_socket.cfg.redis.disable_for_failed_hosts) return
    if (!server.notes.redis) return

    const expiry = tls_socket.cfg.redis.disable_inbound_expiry || 3600

    this.lognotice(connection, `STARTTLS failed. Marking ${connection.remote.ip} as non-TLS host for ${expiry} seconds`)

    server.notes.redis.setEx(`no_tls|${connection.remote.ip}`, expiry, new Date().toISOString())
}

exports.upgrade_connection = function (next, connection, params) {
    if (!connection.tls.advertised) return next()

    /* Watch for STARTTLS directive from client. */
    if (params[0].toUpperCase() !== 'STARTTLS') return next()

    // RFC 3207 §4: discard any plaintext the client pipelined after
    // STARTTLS. Otherwise connection.respond() restores state to CMD and
    // re-enters _process_data(), parsing and executing those buffered
    // cleartext commands before the TLS handshake completes (STARTTLS
    // command injection). Mirrors the buffer-nuke already used for
    // SSL-over-plaintext detection in connection.process_line().
    connection.current_data = null

    /* Respond to STARTTLS command. */
    connection.respond(220, 'Go ahead.')

    const plugin = this
    let called_next = false
    // adjust plugin.timeout like so: echo '45' > config/tls.timeout
    const timeout = plugin.timeout - 1

    function nextOnce(disconnected) {
        if (called_next) return
        called_next = true
        clearTimeout(connection.notes.tls_timer)
        if (!disconnected) connection.lognotice(plugin, 'timeout setting up TLS')
        plugin.set_notls(connection)
        return next(DENYSOFTDISCONNECT)
    }

    if (timeout && timeout > 0) {
        connection.notes.tls_timer = setTimeout(nextOnce, timeout * 1000)
    }

    connection.notes.cleanUpDisconnect = nextOnce

    /* Upgrade the connection to TLS. */
    connection.client.upgrade((verified, verifyError, cert, cipher) => {
        if (called_next) return
        clearTimeout(connection.notes.tls_timer)
        called_next = true
        connection.reset_transaction(() => {
            connection.setTLS({
                cipher,
                verified,
                verifyError,
                peerCertificate: cert,
            })

            connection.results.add(plugin, connection.tls)
            plugin.emit_upgrade_msg(connection, verified, verifyError, cert, cipher)
            next(OK)
        })
    })
}

exports.hook_disconnect = (next, connection) => {
    if (connection.notes.cleanUpDisconnect) {
        connection.notes.cleanUpDisconnect(true)
    }
    next()
}

exports.emit_upgrade_msg = function (conn, verified, verifyError, cert, cipher) {
    let msg = 'secured:'
    if (cipher) {
        msg += ` cipher=${cipher.name} version=${cipher.version}`
    }
    msg += ` verified=${verified}`
    if (verifyError) msg += ` error="${verifyError}"`
    if (cert) {
        if (cert.subject) {
            msg += ` cn="${cert.subject.CN}" organization="${cert.subject.O}"`
        }
        if (cert.issuer) msg += ` issuer="${cert.issuer.O}"`
        if (cert.valid_to) msg += ` expires="${cert.valid_to}"`
        if (cert.fingerprint) msg += ` fingerprint=${cert.fingerprint}`
    }

    conn.loginfo(this, msg)
    return msg
}


const __cjsDefault = module.exports
export default __cjsDefault
const __cjsNamed0 = __cjsDefault.advertise_starttls
export { __cjsNamed0 as advertise_starttls }
const __cjsNamed1 = __cjsDefault.emit_upgrade_msg
export { __cjsNamed1 as emit_upgrade_msg }
const __cjsNamed2 = __cjsDefault.hook_disconnect
export { __cjsNamed2 as hook_disconnect }
const __cjsNamed3 = __cjsDefault.net_utils
export { __cjsNamed3 as net_utils }
const __cjsNamed4 = __cjsDefault.register
export { __cjsNamed4 as register }
const __cjsNamed5 = __cjsDefault.set_notls
export { __cjsNamed5 as set_notls }
const __cjsNamed6 = __cjsDefault.shutdown
export { __cjsNamed6 as shutdown }
const __cjsNamed7 = __cjsDefault.upgrade_connection
export { __cjsNamed7 as upgrade_connection }
