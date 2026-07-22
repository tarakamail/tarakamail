import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/constants'

import tlsSocket from '@tarakamail/core/tls_socket'
import netUtils from '@tarakamail/net-utils'

'use strict'
// TLS is built into Haraka. This plugin conditionally advertises STARTTLS.
// see 'haraka -h tls' for help

// exported so tests can override config dir
export const netUtils = netUtils

export function register () {
    this.tlsSocket = this.server?.tls ?? tlsSocket
    this.tlsSocket.loadTlsIni()

    if (this.tlsSocket.cfg.redis.disableForFailedHosts) this.logdebug('Will disable STARTTLS for failing TLS hosts')

    this.registerHook('capabilities', 'advertise_starttls')
    this.registerHook('unrecognized_command', 'upgrade_connection')
}

export function shutdown () {
    if (this.tlsSocket?.shutdown) this.tlsSocket.shutdown()
}

export function advertiseStarttls (next, connection) {
    // if no TLS setup incomplete/invalid, don't advertise
    const tlsContext = this.tlsSocket ?? tlsSocket
    if (!tlsContext.tlsValid) {
        this.logerror('no valid TLS config')
        return next()
    }

    /* Caution: do not advertise STARTTLS if already TLS upgraded */
    if (connection.tls.enabled) return next()

    if (this.netUtils.ipInList(tlsContext.cfg.noTlsHosts, connection.remote.ip)) {
        return next()
    }

    function enableTls() {
        connection.capabilities.push('STARTTLS')
        connection.tls.advertised = true
        next()
    }

    // check if local port is excluded from starttls advertisement
    if (tlsContext.cfg.main.noStarttlsPorts.includes(connection.local.port)) return next()

    // exclude port 587 from NO-GO
    if (connection.local.port === 587) return enableTls()

    if (!tlsContext.cfg.redis || !connection.server.notes.redis) {
        return enableTls()
    }

    const { redis } = connection.server.notes
    const dbkey = `no_tls|${connection.remote.ip}`

    redis
        .get(dbkey)
        .then((dbr) => {
            if (!dbr) return enableTls()
            connection.results.add(this, { msg: 'no_tls' })
            next(CONT, 'STARTTLS disabled because previous attempt failed')
        })
        .catch((err) => {
            connection.results.add(this, { err })
            enableTls()
        })
}

export function setNotls (connection) {
    const tlsContext = this.tlsSocket ?? tlsSocket
    if (!tlsContext.cfg.redis.disableForFailedHosts) return
    if (!connection.server.notes.redis) return

    const expiry = tlsContext.cfg.redis.disableInboundExpiry || 3600

    this.lognotice(connection, `STARTTLS failed. Marking ${connection.remote.ip} as non-TLS host for ${expiry} seconds`)

    connection.server.notes.redis.setEx(`no_tls|${connection.remote.ip}`, expiry, new Date().toISOString())
}

export function upgradeConnection (next, connection, params) {
    if (!connection.tls.advertised) return next()

    /* Watch for STARTTLS directive from client. */
    if (params[0].toUpperCase() !== 'STARTTLS') return next()

    // RFC 3207 §4: discard any plaintext the client pipelined after
    // STARTTLS. Otherwise connection.respond() restores state to CMD and
    // re-enters _process_data(), parsing and executing those buffered
    // cleartext commands before the TLS handshake completes (STARTTLS
    // command injection). Mirrors the buffer-nuke already used for
    // SSL-over-plaintext detection in connection.process_line().
    connection.currentData = null

    /* Respond to STARTTLS command. */
    connection.respond(220, 'Go ahead.')

    const plugin = this
    let calledNext = false
    // adjust plugin.timeout like so: echo '45' > config/tls.timeout
    const timeout = plugin.timeout - 1

    function nextOnce(disconnected) {
        if (calledNext) return
        calledNext = true
        clearTimeout(connection.notes.tlsTimer)
        if (!disconnected) connection.lognotice(plugin, 'timeout setting up TLS')
        plugin.setNotls(connection)
        return next(DENYSOFTDISCONNECT)
    }

    if (timeout && timeout > 0) {
        connection.notes.tlsTimer = setTimeout(nextOnce, timeout * 1000)
    }

    connection.notes.cleanUpDisconnect = nextOnce

    /* Upgrade the connection to TLS. */
    connection.client.upgrade((verified, verifyError, cert, cipher) => {
        if (calledNext) return
        clearTimeout(connection.notes.tlsTimer)
        calledNext = true
        connection.resetTransaction(() => {
            connection.setTLS({
                cipher,
                verified,
                verifyError,
                peerCertificate: cert,
            })

            connection.results.add(plugin, connection.tls)
            plugin.emitUpgradeMsg(connection, verified, verifyError, cert, cipher)
            next(OK)
        })
    })
}

export const hookDisconnect = (next, connection) => {
    if (connection.notes.cleanUpDisconnect) {
        connection.notes.cleanUpDisconnect(true)
    }
    next()
}

export function emitUpgradeMsg (conn, verified, verifyError, cert, cipher) {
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
        if (cert.validTo) msg += ` expires="${cert.validTo}"`
        if (cert.fingerprint) msg += ` fingerprint=${cert.fingerprint}`
    }

    conn.loginfo(this, msg)
    return msg
}

const plugin = { advertiseStarttls, emitUpgradeMsg, hookDisconnect, netUtils, register, setNotls, shutdown, upgradeConnection }
export default plugin
