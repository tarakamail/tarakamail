import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'

import crypto from 'node:crypto'
import tlds from '@tarakamail/core/tld'
import utils from '@tarakamail/core/utils'

// Base authentication plugin.
// This cannot be used on its own. You need to inherit from it.
// See plugins/auth/flat_file.js for an example.

// Note: You can disable setting `connection.notes.auth_passwd` by `plugin.blankout_password = true`


const authCommand = 'AUTH'
const authMethodCramMd5 = 'CRAM-MD5'
const authMethodPlain = 'PLAIN'
const authMethodLogin = 'LOGIN'
const loginString1 = 'VXNlcm5hbWU6' //Username: base64 coded
const loginString2 = 'UGFzc3dvcmQ6' //Password: base64 coded

export const hookCapabilities = (next, connection) => {
    // Don't offer AUTH capabilities unless session is encrypted
    if (!connection.tls.enabled) return next()

    const methods = ['PLAIN', 'LOGIN', 'CRAM-MD5']
    connection.capabilities.push(`AUTH ${methods.join(' ')}`)
    connection.notes.allowedAuthMethods = methods
    next()
}

// Override this at a minimum. Run cb(passwd) to provide a password.
export const getPlainPasswd = (user, connection, cb) => cb()

export function hookUnrecognizedCommand (next, connection, params) {
    if (params[0].toUpperCase() === authCommand && params[1]) {
        return this.selectAuthMethod(next, connection, params.slice(1).join(' '))
    }
    if (!connection.notes.authenticating) return next()

    const am = connection.notes.authMethod
    if (am === authMethodCramMd5 && connection.notes.authTicket) {
        return this.authCramMd5(next, connection, params)
    }
    if (am === authMethodLogin) {
        return this.authLogin(next, connection, params)
    }
    if (am === authMethodPlain) {
        return this.authPlain(next, connection, params)
    }
    next()
}

export function checkPlainPasswd (connection, user, passwd, cb) {
    function callback(plainPw) {
        cb(plainPw === null ? false : plainPw === passwd)
    }
    if (this.getPlainPasswd.length == 2) {
        this.getPlainPasswd(user, callback)
    } else if (this.getPlainPasswd.length == 3) {
        this.getPlainPasswd(user, connection, callback)
    } else {
        throw 'Invalid number of arguments for get_plain_passwd'
    }
}

export function checkCramMd5Passwd (connection, user, passwd, cb) {
    function callback(plainPw) {
        if (plainPw == null) return cb(false)

        const hmac = crypto.createHmac('md5', plainPw.toString())
        hmac.update(connection.notes.authTicket)

        if (hmac.digest('hex') === passwd) return cb(true)

        cb(false)
    }
    if (this.getPlainPasswd.length == 2) {
        this.getPlainPasswd(user, callback)
    } else if (this.getPlainPasswd.length == 3) {
        this.getPlainPasswd(user, connection, callback)
    } else {
        throw 'Invalid number of arguments for get_plain_passwd'
    }
}

export function checkUser (next, connection, credentials, method) {
    const plugin = this
    connection.notes.authenticating = false
    if (!(credentials[0] && credentials[1])) {
        connection.respond(504, 'Invalid AUTH string', () => {
            connection.resetTransaction(() => next(OK))
        })
        return
    }

    // valid: (true|false)
    // opts: ({ message, code }|String)
    function passwdOk(valid, opts) {
        const statusCode = (typeof opts === 'object' && opts.code) || (valid ? 235 : 535)
        const statusMessage =
            (typeof opts === 'object' ? opts.message : opts) ||
            (valid ? '2.7.0 Authentication successful' : '5.7.8 Authentication failed')

        // The AUTH username is attacker-controlled (base64-decoded). Strip
        // control chars before it is stored in notes or emitted into the
        // Authentication-Results header (header injection).
        // eslint-disable-next-line no-control-regex
        const safeUser = String(credentials[0] ?? '').replace(/[\x00-\x1f\x7f]/g, '')

        if (valid) {
            connection.relaying = true
            connection.results.add({ name: 'relay' }, { pass: plugin.name })

            connection.results.add(
                { name: 'auth' },
                {
                    pass: plugin.name,
                    method,
                    user: safeUser,
                },
            )

            connection.respond(statusCode, statusMessage, () => {
                connection.authheader = '(authenticated bits=0)\n'
                connection.authResults(`auth=pass (${method.toLowerCase()})`)
                connection.notes.authUser = safeUser
                if (!plugin.blankoutPassword) connection.notes.authPasswd = credentials[1]
                next(OK)
            })
            return
        }

        if (!connection.notes.authFails) connection.notes.authFails = 0

        connection.notes.authFails++
        connection.results.add({ name: 'auth' }, { fail: `${plugin.name}/${method}` })

        let delay = Math.pow(2, connection.notes.authFails - 1)
        if (plugin.timeout && delay >= plugin.timeout) {
            delay = plugin.timeout - 1
        }
        connection.lognotice(plugin, `delaying for ${delay} seconds`)
        // here we include the username, as shown in RFC 5451 example
        connection.authResults(`auth=fail (${method.toLowerCase()}) smtp.auth=${safeUser}`)
        setTimeout(() => {
            connection.respond(statusCode, statusMessage, () => {
                connection.resetTransaction(() => next(OK))
            })
        }, delay * 1000)
    }

    if (method === authMethodPlain || method === authMethodLogin) {
        plugin.checkPlainPasswd(connection, credentials[0], credentials[1], passwdOk)
    } else if (method === authMethodCramMd5) {
        plugin.checkCramMd5Passwd(connection, credentials[0], credentials[1], passwdOk)
    }
}

export function selectAuthMethod (next, connection, method) {
    const split = method.split(/\s+/)
    method = split.shift().toUpperCase()
    if (!connection.notes.allowedAuthMethods) return next()
    if (!connection.notes.allowedAuthMethods.includes(method)) return next()

    if (connection.notes.authenticating) return next(DENYDISCONNECT, 'bad protocol')

    connection.notes.authenticating = true
    connection.notes.authMethod = method

    if (method === authMethodPlain) return this.authPlain(next, connection, split)
    if (method === authMethodLogin) return this.authLogin(next, connection, split)
    if (method === authMethodCramMd5) return this.authCramMd5(next, connection)
}

export function authPlain (next, connection, params) {
    // one parameter given on line, either:
    //    AUTH PLAIN <param> or
    //    AUTH PLAIN\n
    //...
    //    <param>
    if (params[0]) {
        const credentials = utils.unbase64(params[0]).split(/\0/)
        credentials.shift() // Discard authid
        this.checkUser(next, connection, credentials, authMethodPlain)
        return
    }

    if (connection.notes.authPlainAskedLogin) {
        return next(DENYDISCONNECT, 'bad protocol')
    }

    connection.respond(334, ' ', () => {
        connection.notes.authPlainAskedLogin = true
        next(OK)
    })
}

export function authLogin (next, connection, params) {
    if (
        (!connection.notes.authLoginAskedLogin && params[0]) ||
        (connection.notes.authLoginAskedLogin && !connection.notes.authLoginUserlogin)
    ) {
        if (!params[0]) return next(DENYDISCONNECT, 'bad protocol')

        const login = utils.unbase64(params[0])
        connection.respond(334, loginString2, () => {
            connection.notes.authLoginUserlogin = login
            connection.notes.authLoginAskedLogin = true
            next(OK)
        })
        return
    }

    if (connection.notes.authLoginUserlogin) {
        const credentials = [connection.notes.authLoginUserlogin, utils.unbase64(params[0])]

        connection.notes.authLoginUserlogin = null
        connection.notes.authLoginAskedLogin = false

        return this.checkUser(next, connection, credentials, authMethodLogin)
    }

    connection.respond(334, loginString1, () => {
        connection.notes.authLoginAskedLogin = true
        next(OK)
    })
}

export function authCramMd5 (next, connection, params) {
    if (params) {
        const credentials = utils.unbase64(params[0]).split(' ')
        return this.checkUser(next, connection, credentials, authMethodCramMd5)
    }

    const ticket = `<${this.hexi(Math.floor(Math.random() * 1000000))}.${this.hexi(Date.now())}@${connection.local.host}>`

    connection.loginfo(this, `ticket: ${ticket}`)
    connection.respond(334, utils.base64(ticket), () => {
        connection.notes.authTicket = ticket
        next(OK)
    })
}

export const hexi = (number) => String(Math.abs(parseInt(number)).toString(16))

export function constrainSender (next, connection, params) {
    if (this?.cfg?.main?.constrainSender === false) return next()

    const au = connection.results.get('auth')?.user
    if (!au) return next()

    const ad = /@/.test(au) ? au.split('@').pop() : null
    const ed = params[0].host

    if (!ad || !ed) return next()

    const authOd = tlds.getOrganizationalDomain(ad)
    const envelopeOd = tlds.getOrganizationalDomain(ed)

    if (authOd === envelopeOd) return next()

    next(DENY, `Envelope domain '${envelopeOd}' doesn't match AUTH domain '${authOd}'`)
}

const plugin = { authCramMd5, authLogin, authPlain, checkCramMd5Passwd, checkPlainPasswd, checkUser, constrainSender, getPlainPasswd, hexi, hookCapabilities, hookUnrecognizedCommand, selectAuthMethod }
export default plugin
