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
'use strict'
// Simple string signatures

exports.hook_data = (next, connection) => {
    // enable mail body parsing
    if (connection?.transaction) connection.transaction.parse_body = true
    next()
}

exports.hook_data_post = function (next, connection) {
    if (!connection?.transaction) return next()

    const sigs = this.config.get('data.signatures', 'list')

    if (check_sigs(sigs, connection.transaction.body)) {
        return next(DENY, 'Mail matches a known spam signature')
    }
    next()
}

function check_sigs(sigs, body) {
    for (let i = 0, l = sigs.length; i < l; i++) {
        if (body.bodytext.includes(sigs[i])) return 1
    }

    for (let i = 0, l = body.children.length; i < l; i++) {
        if (check_sigs(sigs, body.children[i])) return 1
    }
    return 0
}


const __cjsDefault = module.exports
export default __cjsDefault
const __cjsNamed0 = __cjsDefault.hook_data
export { __cjsNamed0 as hook_data }
const __cjsNamed1 = __cjsDefault.hook_data_post
export { __cjsNamed1 as hook_data_post }
