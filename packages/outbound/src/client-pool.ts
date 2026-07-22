const api = {}
import utilModule from 'node:util'
import utilsModule from '@tarakamail/core/utils'
import netUtilsmodule from '@tarakamail/core/net'
import tlsSocketmodule from '@tarakamail/core/tls-socket'
import loggerModule from '@tarakamail/core/logger'
import configModule from './config'


const util = utilModule

const utils = utilsModule
const netUtils = netUtilsmodule

const tlsSocket = tlsSocketmodule
const logger = loggerModule
const obc = configModule

api.name = 'outbound'

// Get a socket for the given attributes.
api.getClient = function (mx, callback) {
    const socketArgs = mx.path ? { path: mx.path } : { port: mx.port, host: mx.exchange, localAddress: mx.bind }

    const socket = tlsSocket.connect(socketArgs)
    netUtils.addLineProcessor(socket)

    socket.name = `outbound::${JSON.stringify(socketArgs)}`
    socket.__uuid = utils.uuid()
    socket.setTimeout(obc.cfg.connectTimeout * 1000)

    logger.debug(api, `created ${socket.name}`, { uuid: socket.__uuid })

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

api.releaseClient = (socket, mx) => {
    let logMsg = `release_client: ${socket.name}`
    if (mx.bind) logMsg += ` from ${mx.bind}`
    logger.debug(api, logMsg)
    socket.removeAllListeners()
    socket.destroy()
}

export default api
const exportedName = api.name
export { exportedName as name }
const exportedGetClient = api.getClient
export { exportedGetClient as getClient }
const exportedReleaseClient = api.releaseClient
export { exportedReleaseClient as releaseClient }
