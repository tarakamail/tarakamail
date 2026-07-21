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

const path = require('node:path')

// Resolve to an absolute module id. Callers may pass a path relative to
// cwd; bare require() would otherwise resolve it relative to this file.
function module_id(name) {
  return require.resolve(path.resolve(name))
}

// require() caches modules, so without busting the cache an edited .js
// config (or a changed process.env it reads) would never be picked up by
// the file watcher. Bust it so .js hot-reloads like every other format.
function fresh_require(name) {
  const id = module_id(name)
  delete require.cache[id]
  return require(id)
}

exports.load = (name) => {
  return fresh_require(name)
}

exports.loadPromise = async (name) => {
  return fresh_require(name)
}

exports.empty = () => {
  return {}
}


const __cjsDefault = module.exports
export default __cjsDefault
const __cjsNamed0 = __cjsDefault.empty
export { __cjsNamed0 as empty }
const __cjsNamed1 = __cjsDefault.load
export { __cjsNamed1 as load }
const __cjsNamed2 = __cjsDefault.loadPromise
export { __cjsNamed2 as loadPromise }
