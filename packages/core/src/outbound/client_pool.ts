const api = {}
import utilModule from 'node:util'
import utilsModule from '@tarakamail/utils'
import net_utilsModule from '@tarakamail/net-utils'
import tls_socketModule from '../tls_socket'
import loggerModule from '../logger'
import configModule from './config'


const util = utilModule

const utils = utilsModule
const net_utils = net_utilsModule

const tls_socket = tls_socketModule
const logger = loggerModule
const obc = configModule

api.name = 'outbound'

// Get a socket for the given attributes.
api.get_client = function (mx, callback) {
    const socketArgs = mx.path ? { path: mx.path } : { port: mx.port, host: mx.exchange, localAddress: mx.bind }

    const socket = tls_socket.connect(socketArgs)
    net_utils.add_line_processor(socket)

    socket.name = `outbound::${JSON.stringify(socketArgs)}`
    socket.__uuid = utils.uuid()
    socket.setTimeout(obc.cfg.connect_timeout * 1000)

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

api.release_client = (socket, mx) => {
    let logMsg = `release_client: ${socket.name}`
    if (mx.bind) logMsg += ` from ${mx.bind}`
    logger.debug(api, logMsg)
    socket.removeAllListeners()
    socket.destroy()
}

export default api
const exported_name = api.name
export { exported_name as name }
const exported_get_client = api.get_client
export { exported_get_client as get_client }
const exported_release_client = api.release_client
export { exported_release_client as release_client }
