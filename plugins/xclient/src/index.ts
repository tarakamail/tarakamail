import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, nextHook as nextHook, ok as OK } from '@tarakamail/core/constants'

import net from 'node:net'
import utils from '@tarakamail/core/utils'
import DSN from '@tarakamail/core/dsn'

// Implementation of XCLIENT protocol
// See http://www.postfix.org/XCLIENT_README.html


let allowedHosts = {}

export function register () {
    this.loadXclientHosts()
}

export function loadXclientHosts () {
    const cfg = this.config.get('xclient.hosts', 'list', () => {
        this.loadXclientHosts()
    })
    const ah = {}
    for (const i in cfg) {
        ah[cfg[i]] = true
    }
    allowedHosts = ah
}

function xclientAllowed(ip) {
    return !!(ip === '127.0.0.1' || ip === '::1' || allowedHosts[ip])
}

export const hookCapabilities = (next, connection) => {
    if (xclientAllowed(connection.remote.ip)) {
        connection.capabilities.push('XCLIENT NAME ADDR PROTO HELO LOGIN')
    }
    next()
}

export function hookUnrecognizedCommand (next, connection, params) {
    if (params[0] !== 'XCLIENT') return next()

    // XCLIENT is not allowed after transaction start
    if (connection?.transaction) {
        return next(DENY, DSN.protoUnspecified('Mail transaction in progress', 503))
    }

    if (!xclientAllowed(connection?.remote?.ip)) {
        return next(DENY, DSN.protoUnspecified('Not authorized', 550))
    }

    // If we get here - the client is allowed to use XCLIENT
    // Process arguments
    const args = new String(params[1]).toLowerCase().split(/ /)
    const xclient = {}
    for (const arg of args) {
        const match = /^([^=]+)=([^ ]+)/.exec(arg)
        if (match) {
            connection.logdebug(this, `found key=${match[1]} value=${match[2]}`)
            switch (match[1]) {
                case 'destaddr':
                case 'addr': {
                    // IPv6 is prefixed in the XCLIENT protocol
                    let ipv6
                    if ((ipv6 = /^IPV6:(.+)$/i.exec(match[2]))) {
                        // Validate
                        if (net.isIPv6(ipv6[1])) {
                            xclient[match[1]] = ipv6[1]
                        }
                    } else if (!/\[UNAVAILABLE\]/i.test(match[2])) {
                        // IPv4
                        if (net.isIPv4(match[2])) {
                            xclient[match[1]] = match[2]
                        }
                    }
                    break
                }
                case 'proto':
                    // SMTP or ESMTP
                    if (/^e?smtp/i.test(match[2])) {
                        xclient[match[1]] = match[2]
                    }
                    break
                case 'name':
                case 'port':
                case 'helo':
                case 'login':
                case 'destport':
                    if (!/\[(UNAVAILABLE|TEMPUNAVAIL)\]/i.test(match[2])) {
                        xclient[match[1]] = match[2]
                    }
                    break
                default:
                    connection.logwarn(this, `unknown argument: ${arg}`)
            }
        } else {
            connection.logwarn(this, `unknown argument: ${arg}`)
        }
    }

    // Abort if we don't have a valid IP address
    if (!xclient.addr) {
        return next(DENY, DSN.protoInvalidCmdArgs('No valid IP address found', 501))
    }

    // Apply changes
    const newUuid = utils.uuid()
    connection.loginfo(this, `new uuid=${newUuid}`)
    connection.uuid = newUuid
    connection.resetTransaction()
    connection.relaying = false
    connection.set('remote.ip', xclient.addr)
    connection.set('remote.host', xclient.name ? xclient.name : undefined)
    connection.set('remote.login', xclient.login ? xclient.login : undefined)
    connection.set('hello.host', xclient.helo ? xclient.helo : undefined)
    connection.set('local.ip', xclient.destaddr ? xclient.destaddr : undefined)
    // parseInt so downstream numeric checks (e.g. the 587/465 auth-required
    // gate in connection.cmd_mail) work; matches the PROXY path.
    connection.set('local.port', xclient.destport ? parseInt(xclient.destport, 10) : undefined)
    if (xclient.proto) {
        connection.set('hello', 'verb', xclient.proto === 'esmtp' ? 'EHLO' : 'HELO')
    }
    connection.esmtp = xclient.proto === 'esmtp'
    connection.xclient = true
    if (!xclient.name) return next(nextHook, 'lookup_rdns')

    next(nextHook, 'connect')
}

const plugin = { hookCapabilities, hookUnrecognizedCommand, loadXclientHosts, register }
export default plugin
