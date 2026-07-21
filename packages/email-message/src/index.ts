import { createRequire as __createRequire } from 'node:module'
import { fileURLToPath as __fileURLToPath } from 'node:url'
import { dirname as __pathDirname } from 'node:path'
import * as __cjsImport0 from './lib/attachment-stream'
import * as __cjsImport1 from './lib/body'
import * as __cjsImport2 from './lib/header'
import * as __cjsImport3 from '@tarakamail/message-stream'

const __nativeRequire = __createRequire(import.meta.url)
const require = (specifier) => {
  switch (specifier) {
    case './lib/attachment-stream': return __cjsImport0.default ?? __cjsImport0
    case './lib/body': return __cjsImport1.default ?? __cjsImport1
    case './lib/header': return __cjsImport2.default ?? __cjsImport2
    case '@tarakamail/message-stream': return __cjsImport3.default ?? __cjsImport3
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

const Header = require('./lib/header')
const Body = require('./lib/body')
const AttachmentStream = require('./lib/attachment-stream')

exports.Header = Header
exports.Body = Body
exports.stream = require('@tarakamail/message-stream')
exports.createAttachmentStream = (header) => new AttachmentStream(header)


const __cjsDefault = module.exports
export default __cjsDefault
const __cjsNamed0 = __cjsDefault.Body
export { __cjsNamed0 as Body }
const __cjsNamed1 = __cjsDefault.Header
export { __cjsNamed1 as Header }
const __cjsNamed2 = __cjsDefault.createAttachmentStream
export { __cjsNamed2 as createAttachmentStream }
const __cjsNamed3 = __cjsDefault.stream
export { __cjsNamed3 as stream }
