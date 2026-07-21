import { createRequire as __createRequire } from 'node:module'
import { fileURLToPath as __fileURLToPath } from 'node:url'
import { dirname as __pathDirname } from 'node:path'
import * as __cjsImport0 from '@tarakamail/config'

const __nativeRequire = __createRequire(import.meta.url)
const require = (specifier) => {
  switch (specifier) {
    case '@tarakamail/config': return __cjsImport0.default ?? __cjsImport0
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

const { Resolver } = require('node:dns').promises

// Export config so it can be overridden by tests or set by main module
exports.config = require('@tarakamail/config')

let dnsResolver = null

// ESM modules cannot be evicted from require.cache. This explicit reset keeps
// the old reload-oriented test and embedding use case available.
exports.resetDnsResolver = function () {
  dnsResolver = null
}

function createDnsResolver() {
  const cfg = exports.config.get('net-utils.ini', 'ini') || {}
  return new Resolver({
    timeout: cfg.dns?.timeout || 25000,
    tries: cfg.dns?.tries || 1,
  })
}

exports.getDnsResolver = function () {
  if (!dnsResolver) {
    dnsResolver = createDnsResolver()
    exports.config.get('net-utils.ini', 'ini', () => {
      dnsResolver = createDnsResolver()
    })
  }
  return dnsResolver
}


const __cjsDefault = module.exports
export default __cjsDefault
const __cjsNamed0 = __cjsDefault.config
export { __cjsNamed0 as config }
const __cjsNamed1 = __cjsDefault.getDnsResolver
export { __cjsNamed1 as getDnsResolver }
const __cjsNamed2 = __cjsDefault.resetDnsResolver
export { __cjsNamed2 as resetDnsResolver }
