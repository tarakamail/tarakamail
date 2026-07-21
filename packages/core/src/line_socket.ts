import { createRequire as __createRequire } from 'node:module'
import { fileURLToPath as __fileURLToPath } from 'node:url'
import { dirname as __pathDirname } from 'node:path'
import * as __cjsImport0 from './tls_socket'
import * as __cjsImport1 from '@tarakamail/net-utils'

const __nativeRequire = __createRequire(import.meta.url)
const require = (specifier) => {
  switch (specifier) {
    case './tls_socket': return __cjsImport0.default ?? __cjsImport0
    case '@tarakamail/net-utils': return __cjsImport1.default ?? __cjsImport1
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
// Back-compat shim. The Socket class lives in @tarakamail/net-utils as LineSocket;
// the line-processing helper is `add_line_processor` there. The connect()
// helper stays here because it depends on Haraka's tls_socket.

const { LineSocket, add_line_processor } = require('@tarakamail/net-utils')

const tls_socket = require('./tls_socket')

exports.Socket = LineSocket

// New interface - uses TLS
exports.connect = (port, host) => {
    let options = {}
    if (typeof port === 'object') {
        options = port
    } else {
        options.port = port
        options.host = host
    }
    const sock = tls_socket.connect(options)
    add_line_processor(sock)
    return sock
}


const __cjsDefault = module.exports
export default __cjsDefault
const __cjsNamed0 = __cjsDefault.Socket
export { __cjsNamed0 as Socket }
const __cjsNamed1 = __cjsDefault.connect
export { __cjsNamed1 as connect }
