const api = {}
import netUtilsmodule from '@tarakamail/net-utils'
import tlsSocketmodule from './tls_socket'

// Back-compat shim. The Socket class lives in @tarakamail/net-utils as LineSocket;
// the line-processing helper is `add_line_processor` there. The connect()
// helper stays here because it depends on Haraka's tls_socket.

const { LineSocket, addLineProcessor } = netUtilsmodule

const tlsSocket = tlsSocketmodule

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
    const sock = tlsSocket.connect(options)
    addLineProcessor(sock)
    return sock
}

export default api
const exportedSocket = api.Socket
export { exportedSocket as Socket }
const exportedConnect = api.connect
export { exportedConnect as connect }
