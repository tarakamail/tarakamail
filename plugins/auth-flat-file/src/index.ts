import { createRequire as __createRequire } from 'node:module'
import { fileURLToPath as __fileURLToPath } from 'node:url'
import { dirname as __pathDirname } from 'node:path'

const __nativeRequire = __createRequire(import.meta.url)
const require = (specifier) => {
  switch (specifier) {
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
// Auth against a flat file

exports.register = function () {
    this.inherits('auth/auth_base')
    this.load_flat_ini()

    if (this.cfg.core.constrain_sender) {
        this.register_hook('mail', 'constrain_sender')
    }
}

exports.load_flat_ini = function () {
    this.cfg = this.config.get(
        'auth_flat_file.ini',
        {
            booleans: ['+core.constrain_sender'],
        },
        () => {
            this.load_flat_ini()
        },
    )

    if (this.cfg.users === undefined) this.cfg.users = {}
}

exports.hook_capabilities = function (next, connection) {
    if (!connection.remote.is_private && !connection.tls.enabled) {
        connection.logdebug(this, 'Auth disabled for insecure public connection')
        return next()
    }

    const methods = this.cfg.core?.methods ? this.cfg.core.methods.split(',') : null
    if (methods && methods.length > 0) {
        connection.capabilities.push(`AUTH ${methods.join(' ')}`)
        connection.notes.allowed_auth_methods = methods
    }
    next()
}

exports.get_plain_passwd = function (user, connection, cb) {
    if (this.cfg.users[user]) return cb(this.cfg.users[user].toString())

    cb()
}


const __cjsDefault = module.exports
export default __cjsDefault
const __cjsNamed0 = __cjsDefault.get_plain_passwd
export { __cjsNamed0 as get_plain_passwd }
const __cjsNamed1 = __cjsDefault.hook_capabilities
export { __cjsNamed1 as hook_capabilities }
const __cjsNamed2 = __cjsDefault.load_flat_ini
export { __cjsNamed2 as load_flat_ini }
const __cjsNamed3 = __cjsDefault.register
export { __cjsNamed3 as register }
