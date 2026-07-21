import { createRequire as __createRequire } from 'node:module'
import { fileURLToPath as __fileURLToPath } from 'node:url'
import { dirname as __pathDirname } from 'node:path'
import * as __cjsImport0 from './logger'

const __nativeRequire = __createRequire(import.meta.url)
const require = (specifier) => {
  switch (specifier) {
    case './logger': return __cjsImport0.default ?? __cjsImport0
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

const iconv = require('iconv-lite')
const logger = require('./logger')

// Optional native iconv for encodings iconv-lite doesn't cover
let Iconv
try {
  Iconv = require('iconv').Iconv
} catch {
  logger.lognotice(
    'Using iconv-lite only. To support rare encodings: npm install iconv',
  )
}

function try_convert(data, encoding) {
  try {
    return iconv.decode(data, encoding)
  } catch {
    if (Iconv) {
      try {
        const converter = new Iconv(encoding, 'UTF-8//TRANSLIT//IGNORE')
        return converter.convert(data).toString()
      } catch (iconvErr) {
        logger.logwarn(
          `iconv conversion from ${encoding} to UTF-8 failed: ${iconvErr.message}`,
        )
      }
    } else {
      logger.logwarn(
        `iconv-lite doesn't support encoding '${encoding}'. Install iconv for rare encoding support: npm install iconv`,
      )
    }
    return data.toString()
  }
}

module.exports = { iconv, Iconv, try_convert }


const __cjsDefault = module.exports
export default __cjsDefault
const __cjsNamed0 = __cjsDefault.Iconv
export { __cjsNamed0 as Iconv }
const __cjsNamed1 = __cjsDefault.iconv
export { __cjsNamed1 as iconv }
const __cjsNamed2 = __cjsDefault.try_convert
export { __cjsNamed2 as try_convert }
