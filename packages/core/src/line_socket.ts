const api = {}
import net_utilsModule from '@tarakamail/net-utils'
import tls_socketModule from './tls_socket'

// Back-compat shim. The Socket class lives in @tarakamail/net-utils as LineSocket;
// the line-processing helper is `add_line_processor` there. The connect()
// helper stays here because it depends on Haraka's tls_socket.

const { LineSocket, add_line_processor } = net_utilsModule

const tls_socket = tls_socketModule

api.Socket = LineSocket

// New interface - uses TLS
api.connect = (port, host) => {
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

export default api
const exported_Socket = api.Socket
export { exported_Socket as Socket }
const exported_connect = api.connect
export { exported_connect as connect }
