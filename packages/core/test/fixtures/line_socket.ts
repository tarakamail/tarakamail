import { createRequire as __createRequire } from 'node:module'
import { fileURLToPath as __fileURLToPath } from 'node:url'
import { dirname as __pathDirname } from 'node:path'
import * as __cjsImport0 from '@tarakamail/test-fixtures'

const __nativeRequire = __createRequire(import.meta.url)
const require = (specifier) => {
  switch (specifier) {
    case '@tarakamail/test-fixtures': return __cjsImport0.default ?? __cjsImport0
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

const events = require('node:events')
const fixtures = require('@tarakamail/test-fixtures')
const { stub } = fixtures.stub

class Socket extends events.EventEmitter {
    constructor(port, host) {
        super()
        this.port = port
        this.host = host
        this.setTimeout = stub()
        this.setKeepAlive = stub()
        this.destroy = stub()
        this.end = stub()
    }
}

exports.Socket = Socket

exports.connect = (port, host) => new Socket(port, host)


const __cjsDefault = module.exports
export default __cjsDefault
const __cjsNamed0 = __cjsDefault.Socket
export { __cjsNamed0 as Socket }
const __cjsNamed1 = __cjsDefault.connect
export { __cjsNamed1 as connect }
