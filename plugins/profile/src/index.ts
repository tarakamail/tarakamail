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
let prof

function getProfiler() {
    return (prof ??= require('v8-profiler'))
}

exports.hook_connect_init = (next, conn) => {
    getProfiler().startProfiling(`Connection from: ${conn.remote.ip}`)
    next()
}

exports.hook_disconnect = (next, conn) => {
    getProfiler().stopProfiling(`Connection from: ${conn.remote.ip}`)
    next()
}


const __cjsDefault = module.exports
export default __cjsDefault
const __cjsNamed0 = __cjsDefault.hook_connect_init
export { __cjsNamed0 as hook_connect_init }
const __cjsNamed1 = __cjsDefault.hook_disconnect
export { __cjsNamed1 as hook_disconnect }
