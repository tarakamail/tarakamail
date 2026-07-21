import { createRequire as __createRequire } from 'node:module'
import { fileURLToPath as __fileURLToPath } from 'node:url'
import { dirname as __pathDirname } from 'node:path'
import * as __cjsImport0 from '@tarakamail/core/outbound'

const __nativeRequire = __createRequire(import.meta.url)
const require = (specifier) => {
  switch (specifier) {
    case '@tarakamail/core/outbound': return __cjsImport0.default ?? __cjsImport0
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
// This plugin is entirely redundant. The core will queue outbound mails
// automatically just like this. It is kept here for backwards compatibility
// purposes only.

const outbound = require('@tarakamail/core/outbound')

exports.hook_queue_outbound = (next, connection) => {
    // if not relaying, don't deliver outbound
    if (!connection?.relaying) return next()

    outbound.send_trans_email(connection?.transaction, next)
}


const __cjsDefault = module.exports
export default __cjsDefault
const __cjsNamed0 = __cjsDefault.hook_queue_outbound
export { __cjsNamed0 as hook_queue_outbound }
