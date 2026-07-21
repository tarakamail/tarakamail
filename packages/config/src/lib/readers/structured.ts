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

const fs = require('node:fs')
const fsp = require('node:fs/promises')
const yaml = require('yaml')

const UNSUPPORTED_TYPE = 'Unsupported structured config type'

const parseHjson = (data) => {
  try {
    return require('hjson').parse(data)
  } catch (err) {
    if (err.code === 'MODULE_NOT_FOUND' && /'hjson'/.test(err.message)) {
      throw new Error('HJSON support requires the optional dependency "hjson". Install it with `npm install hjson`.', {
        cause: err,
      })
    }
    throw err
  }
}

const getParser = (type) => {
  switch (type) {
    case 'json':
      return JSON.parse
    case 'hjson':
      return parseHjson
    case 'yaml':
      return yaml.parse
    default:
      throw new Error(`${UNSUPPORTED_TYPE}: ${type}`)
  }
}

exports.load = (name, type) => getParser(type)(fs.readFileSync(name, 'UTF-8'))

exports.loadPromise = async (name, type) => getParser(type)(await fsp.readFile(name, 'UTF-8'))

exports.empty = () => ({})


const __cjsDefault = module.exports
export default __cjsDefault
const __cjsNamed0 = __cjsDefault.empty
export { __cjsNamed0 as empty }
const __cjsNamed1 = __cjsDefault.load
export { __cjsNamed1 as load }
const __cjsNamed2 = __cjsDefault.loadPromise
export { __cjsNamed2 as loadPromise }
