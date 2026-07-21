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
// Bridge AUTH requests to SMTP server

exports.register = function () {
    this.inherits('auth/auth_proxy')
    this.load_flat_ini()
}

exports.load_flat_ini = function () {
    this.cfg = this.config.get('smtp_bridge.ini', () => {
        this.load_flat_ini()
    })
}

exports.check_plain_passwd = function (connection, user, passwd, cb) {
    let { host } = this.cfg.main
    if (this.cfg.main.port) {
        host = `${host}:${this.cfg.main.port}`
    }
    this.try_auth_proxy(connection, host, user, passwd, cb)
}


const __cjsDefault = module.exports
export default __cjsDefault
const __cjsNamed0 = __cjsDefault.check_plain_passwd
export { __cjsNamed0 as check_plain_passwd }
const __cjsNamed1 = __cjsDefault.load_flat_ini
export { __cjsNamed1 as load_flat_ini }
const __cjsNamed2 = __cjsDefault.register
export { __cjsNamed2 as register }
