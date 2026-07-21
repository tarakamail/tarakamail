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
// record_envelope_addresses

// documentation via: haraka -h plugins/record_envelope_addresses

exports.hook_rcpt = (next, connection, params) => {
    if (connection?.transaction) {
        connection.transaction.add_header('X-Envelope-To', params[0].address)
    }
    next()
}

exports.hook_mail = (next, connection, params) => {
    if (connection?.transaction) {
        connection.transaction.add_header('X-Envelope-From', params[0].address)
    }
    next()
}


const __cjsDefault = module.exports
export default __cjsDefault
const __cjsNamed0 = __cjsDefault.hook_mail
export { __cjsNamed0 as hook_mail }
const __cjsNamed1 = __cjsDefault.hook_rcpt
export { __cjsNamed1 as hook_rcpt }
