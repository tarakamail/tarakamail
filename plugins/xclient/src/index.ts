import { createRequire as __createRequire } from 'node:module'
import { fileURLToPath as __fileURLToPath } from 'node:url'
import { dirname as __pathDirname } from 'node:path'
import * as __cjsImport0 from '@tarakamail/dsn'
import * as __cjsImport1 from '@tarakamail/utils'

const __nativeRequire = __createRequire(import.meta.url)
const require = (specifier) => {
  switch (specifier) {
    case '@tarakamail/dsn': return __cjsImport0.default ?? __cjsImport0
    case '@tarakamail/utils': return __cjsImport1.default ?? __cjsImport1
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
// Implementation of XCLIENT protocol
// See http://www.postfix.org/XCLIENT_README.html

const net = require('node:net')

const utils = require('@tarakamail/utils')
const DSN = require('@tarakamail/dsn')
let allowed_hosts = {}

exports.register = function () {
    this.load_xclient_hosts()
}

exports.load_xclient_hosts = function () {
    const cfg = this.config.get('xclient.hosts', 'list', () => {
        this.load_xclient_hosts()
    })
    const ah = {}
    for (const i in cfg) {
        ah[cfg[i]] = true
    }
    allowed_hosts = ah
}

function xclient_allowed(ip) {
    return !!(ip === '127.0.0.1' || ip === '::1' || allowed_hosts[ip])
}

exports.hook_capabilities = (next, connection) => {
    if (xclient_allowed(connection.remote.ip)) {
        connection.capabilities.push('XCLIENT NAME ADDR PROTO HELO LOGIN')
    }
    next()
}

exports.hook_unrecognized_command = function (next, connection, params) {
    if (params[0] !== 'XCLIENT') return next()

    // XCLIENT is not allowed after transaction start
    if (connection?.transaction) {
        return next(DENY, DSN.proto_unspecified('Mail transaction in progress', 503))
    }

    if (!xclient_allowed(connection?.remote?.ip)) {
        return next(DENY, DSN.proto_unspecified('Not authorized', 550))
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
        return next(DENY, DSN.proto_invalid_cmd_args('No valid IP address found', 501))
    }

    // Apply changes
    const new_uuid = utils.uuid()
    connection.loginfo(this, `new uuid=${new_uuid}`)
    connection.uuid = new_uuid
    connection.reset_transaction()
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
    if (!xclient.name) return next(NEXT_HOOK, 'lookup_rdns')

    next(NEXT_HOOK, 'connect')
}


const __cjsDefault = module.exports
export default __cjsDefault
const __cjsNamed0 = __cjsDefault.hook_capabilities
export { __cjsNamed0 as hook_capabilities }
const __cjsNamed1 = __cjsDefault.hook_unrecognized_command
export { __cjsNamed1 as hook_unrecognized_command }
const __cjsNamed2 = __cjsDefault.load_xclient_hosts
export { __cjsNamed2 as load_xclient_hosts }
const __cjsNamed3 = __cjsDefault.register
export { __cjsNamed3 as register }
