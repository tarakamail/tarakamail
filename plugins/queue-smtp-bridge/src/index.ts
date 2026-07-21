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
// Bridge to an SMTP server
// Overrides the MX and sets the same AUTH user and password

exports.register = function () {
    this.load_flat_ini()
}

exports.load_flat_ini = function () {
    this.cfg = this.config.get('smtp_bridge.ini', () => {
        this.load_flat_ini()
    })
}

exports.hook_data_post = (next, connection) => {
    const txn = connection?.transaction
    if (!txn) return next()

    // Copy auth notes to transaction notes so they're available in hmail.todo.notes
    txn.notes.auth_user = connection.notes.auth_user
    txn.notes.auth_passwd = connection.notes.auth_passwd
    return next()
}

exports.hook_get_mx = function (next, hmail) {
    let priority = 10
    if (this.cfg.main.priority) {
        priority = this.cfg.main.priority
    }
    let authType = null
    if (this.cfg.main.auth_type) {
        authType = this.cfg.main.auth_type
    }
    let port = null
    if (this.cfg.main.port) {
        port = this.cfg.main.port
    }
    return next(OK, {
        priority,
        exchange: this.cfg.main.host,
        port,
        auth_type: authType,
        auth_user: hmail.todo.notes.auth_user,
        auth_pass: hmail.todo.notes.auth_passwd,
    })
}


const __cjsDefault = module.exports
export default __cjsDefault
const __cjsNamed0 = __cjsDefault.hook_data_post
export { __cjsNamed0 as hook_data_post }
const __cjsNamed1 = __cjsDefault.hook_get_mx
export { __cjsNamed1 as hook_get_mx }
const __cjsNamed2 = __cjsDefault.load_flat_ini
export { __cjsNamed2 as load_flat_ini }
const __cjsNamed3 = __cjsDefault.register
export { __cjsNamed3 as register }
