import { createRequire as __createRequire } from 'node:module'
import { fileURLToPath as __fileURLToPath } from 'node:url'
import { dirname as __pathDirname } from 'node:path'
import * as __cjsImport0 from '../logger'
import * as __cjsImport1 from '../tls_socket'
import * as __cjsImport2 from './config'
import * as __cjsImport3 from '@tarakamail/net-utils'
import * as __cjsImport4 from '@tarakamail/utils'

const __nativeRequire = __createRequire(import.meta.url)
const require = (specifier) => {
  switch (specifier) {
    case '../logger': return __cjsImport0.default ?? __cjsImport0
    case '../tls_socket': return __cjsImport1.default ?? __cjsImport1
    case './config': return __cjsImport2.default ?? __cjsImport2
    case '@tarakamail/net-utils': return __cjsImport3.default ?? __cjsImport3
    case '@tarakamail/utils': return __cjsImport4.default ?? __cjsImport4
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

const util = require('node:util')

const utils = require('@tarakamail/utils')
const net_utils = require('@tarakamail/net-utils')

const tls_socket = require('../tls_socket')
const logger = require('../logger')
const obc = require('./config')

exports.name = 'outbound'

// Get a socket for the given attributes.
exports.get_client = function (mx, callback) {
    const socketArgs = mx.path ? { path: mx.path } : { port: mx.port, host: mx.exchange, localAddress: mx.bind }

    const socket = tls_socket.connect(socketArgs)
    net_utils.add_line_processor(socket)

    socket.name = `outbound::${JSON.stringify(socketArgs)}`
    socket.__uuid = utils.uuid()
    socket.setTimeout(obc.cfg.connect_timeout * 1000)

    logger.debug(exports, `created ${socket.name}`, { uuid: socket.__uuid })

    socket.once('connect', () => {
        socket.removeAllListeners('error') // these get added after callback
        socket.removeAllListeners('timeout')
        callback(null, socket)
    })

    socket.once('error', (err) => {
        socket.end()
        socket.removeAllListeners()
        socket.destroy()
        const errMsg = err.message
            ? err.message
            : err instanceof AggregateError
              ? err.errors.map((e) => e.message).join(', ')
              : util.inspect(err, { depth: 3 })
        callback(errMsg, null)
    })

    socket.once('timeout', () => {
        socket.end()
        socket.removeAllListeners()
        socket.destroy()
        callback(`connection timed out to ${socket.name}`, null)
    })
}

exports.release_client = (socket, mx) => {
    let logMsg = `release_client: ${socket.name}`
    if (mx.bind) logMsg += ` from ${mx.bind}`
    logger.debug(exports, logMsg)
    socket.removeAllListeners()
    socket.destroy()
}


const __cjsDefault = module.exports
export default __cjsDefault
const __cjsNamed0 = __cjsDefault.get_client
export { __cjsNamed0 as get_client }
const __cjsNamed1 = __cjsDefault.name
export { __cjsNamed1 as name }
const __cjsNamed2 = __cjsDefault.release_client
export { __cjsNamed2 as release_client }
