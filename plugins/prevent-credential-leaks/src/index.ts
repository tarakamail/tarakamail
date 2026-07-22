import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'


// Prevent a user from sending their AUTH credentials
// This is a simple, primitive form of anti-phishing.

function escapeRegExp(str) {
    return str.replace(/[-[\]/{}()*+?.\\^$|]/g, '\\$&')
}

export const hookData = (next, connection) => {
    const { notes, transaction } = connection ?? {}

    if (transaction && notes?.authUser && notes.authPasswd) {
        transaction.parseBody = true
    }
    next()
}

export const hookDataPost = (next, connection) => {
    if (!(connection.notes.authUser && connection.notes.authPasswd)) {
        return next()
    }

    let user = connection.notes.authUser
    let domain
    const idx = user.indexOf('@')
    if (idx > 0) {
        // If the username is qualified (e.g. user@domain.com)
        // then we make the @domain.com part optional in the regexp.
        // (idx === -1 is "no @"; idx === 0 is a leading @ — neither is
        // a qualified user@domain, so don't split.)
        domain = user.substring(idx)
        user = user.substring(0, idx)
    }
    const passwd = connection.notes.authPasswd
    const boundRegexp = '(?:\\b|\\B)'
    const passwdRegexp = new RegExp(boundRegexp + escapeRegExp(passwd) + boundRegexp, 'm')
    const userRegexp = new RegExp(
        boundRegexp + escapeRegExp(user) + (domain ? `(?:${escapeRegExp(domain)})?` : '') + boundRegexp,
        'im',
    )

    if (lookForCredentials(userRegexp, passwdRegexp, connection?.transaction?.body)) {
        return next(DENY, 'Credential leak detected: never give out your username/password to anyone!')
    }

    next()
}

function lookForCredentials(userRegexp, passwdRegexp, body) {
    if (userRegexp.test(body.bodytext) && passwdRegexp.test(body.bodytext)) {
        return true
    }

    // Check all child parts
    for (let i = 0, l = body.children.length; i < l; i++) {
        if (lookForCredentials(userRegexp, passwdRegexp, body.children[i])) {
            return true
        }
    }

    return false
}

const plugin = { hookData, hookDataPost }
export default plugin
