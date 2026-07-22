
// Auth against a flat file

export function register () {
    this.inherits('auth/auth_base')
    this.loadFlatIni()

    if (this.cfg.core.constrainSender) {
        this.registerHook('mail', 'constrain_sender')
    }
}

export function loadFlatIni () {
    this.cfg = this.config.get(
        'auth_flat_file.ini',
        {
            booleans: ['+core.constrain_sender'],
        },
        () => {
            this.loadFlatIni()
        },
    )

    if (this.cfg.users === undefined) this.cfg.users = {}
}

export function hookCapabilities (next, connection) {
    if (!connection.remote.isPrivate && !connection.tls.enabled) {
        connection.logdebug(this, 'Auth disabled for insecure public connection')
        return next()
    }

    const methods = this.cfg.core?.methods ? this.cfg.core.methods.split(',') : null
    if (methods && methods.length > 0) {
        connection.capabilities.push(`AUTH ${methods.join(' ')}`)
        connection.notes.allowedAuthMethods = methods
    }
    next()
}

export function getPlainPasswd (user, connection, cb) {
    if (this.cfg.users[user]) return cb(this.cfg.users[user].toString())

    cb()
}

const plugin = { getPlainPasswd, hookCapabilities, loadFlatIni, register }
export default plugin
