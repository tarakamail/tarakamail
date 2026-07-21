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

exports.load = (name) => {
  return require('node:fs').readFileSync(name)
}

exports.loadPromise = async (name) => {
  return {
    path: name,
    data: await require('node:fs/promises').readFile(name),
  }
}

exports.empty = () => {
  return null
}


const __cjsDefault = module.exports
export default __cjsDefault
const __cjsNamed0 = __cjsDefault.empty
export { __cjsNamed0 as empty }
const __cjsNamed1 = __cjsDefault.load
export { __cjsNamed1 as load }
const __cjsNamed2 = __cjsDefault.loadPromise
export { __cjsNamed2 as loadPromise }
