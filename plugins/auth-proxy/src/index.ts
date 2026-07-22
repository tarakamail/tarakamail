import utils from '@tarakamail/core/utils'
import netUtils from '@tarakamail/core/net'
import tlsSocket from '@tarakamail/core/tls-socket'

// Proxy AUTH requests selectively by domain


const smtpRegexp = /^(\d{3})([ -])(.*)/

export function register () {
    this.inherits('auth/auth_base')
    this.loadTlsIni()
}

export function loadTlsIni () {
    this.tlsCfg = this.config.get('tls.ini', () => {
        this.loadTlsIni()
    })
}

export const hookCapabilities = (next, connection) => {
    if (connection.tls.enabled) {
        const methods = ['PLAIN', 'LOGIN']
        connection.capabilities.push(`AUTH ${methods.join(' ')}`)
        connection.notes.allowedAuthMethods = methods
    }
    next()
}

export function checkPlainPasswd (connection, user, passwd, cb) {
    let domain = /@([^@]+)$/.exec(user)
    if (domain) {
        domain = domain[1].toLowerCase()
    } else {
        // AUTH user not in user@domain.com format
        connection.logerror(this, `AUTH user="${user}" error="not in required format"`)
        return cb(false)
    }

    // Check if domain exists in configuration file
    const config = this.config.get('auth_proxy.ini')
    if (!config.domains[domain]) {
        connection.logerror(this, `AUTH user="${user}" error="domain '${domain}' is not defined"`)
        return cb(false)
    }

    this.tryAuthProxy(connection, config.domains[domain].split(/[,; ]/), user, passwd, cb)
}

export function tryAuthProxy (connection, hosts, user, passwd, cb) {
    if (!hosts || (hosts && !hosts.length)) return cb(false)
    if (typeof hosts !== 'object') {
        hosts = [hosts]
    }

    const self = this
    const ep = netUtils.endpoint(hosts.shift(), 25)
    if (ep instanceof Error) {
        connection.logerror(this, `invalid host: ${ep.message}`)
        return this.tryAuthProxy(connection, hosts, user, passwd, cb)
    }
    const { host, port } = ep
    let methods = []
    let authComplete = false
    let authSuccess = false
    let command = 'connect'
    let response = []
    let secure = false

    const socket = tlsSocket.connect({ host, port })
    netUtils.addLineProcessor(socket)
    connection.logdebug(this, `attempting connection to host=${host} port=${port}`)
    socket.setTimeout(30 * 1000)
    socket.on('connect', () => {})
    socket.on('close', () => {
        if (!authComplete) {
            // Try next host
            return this.tryAuthProxy(connection, hosts, user, passwd, cb)
        }
        connection.loginfo(this, `AUTH user="${user}" host="${host}" success=${authSuccess}`)
        cb(authSuccess)
    })
    socket.on('timeout', () => {
        connection.logerror(this, 'connection timed out')
        socket.end()
        // Try next host
        this.tryAuthProxy(connection, hosts, user, passwd, cb)
    })
    socket.on('error', (err) => {
        connection.logerror(this, `connection failed to host ${host}: ${err}`)
        socket.end()
    })
    socket.sendCommand = function (cmd, data) {
        let line = cmd + (data ? ` ${data}` : '')
        if (cmd === 'dot') {
            line = '.'
        }
        // Don't leak proxied SASL credentials (AUTH PLAIN <base64>) to logs
        const safe = line.replace(/^(AUTH\s+\S+\s+).+$/i, '$1[redacted]')
        connection.logprotocol(self, `C: ${safe}`)
        command = cmd.toLowerCase()
        this.write(`${line}\r\n`)
        // Clear response buffer from previous command
        response = []
    }
    socket.on('line', function (line) {
        connection.logprotocol(self, `S: ${line}`)
        const matches = smtpRegexp.exec(line)
        if (!matches) {
            connection.logerror(self, `unrecognised response: ${line}`)
            socket.end()
            return
        }

        const code = matches[1]
        const cont = matches[2]
        const rest = matches[3]
        response.push(rest)
        if (cont !== ' ') return

        let key
        let cert

        connection.logdebug(self, `command state: ${command}`)
        if (command === 'ehlo') {
            if (code.startsWith('5')) {
                // EHLO command rejected; abort
                socket.sendCommand('QUIT')
                return
            }
            // Parse CAPABILITIES
            for (const i in response) {
                if (/^STARTTLS/.test(response[i])) {
                    if (secure) continue // silly remote, we've already upgraded
                    // Opportunistic TLS: a client does not need its own
                    // certificate to negotiate TLS, so always STARTTLS when
                    // the backend offers it. The local key/cert are only
                    // attached if configured (mutual TLS), not required.
                    /* eslint no-useless-assignment: 0 */
                    key = self.config.get(self.tlsCfg.main.key || 'tls_key.pem', 'binary')
                    cert = self.config.get(self.tlsCfg.main.cert || 'tls_cert.pem', 'binary')
                    this.on('secure', () => {
                        if (secure) return
                        secure = true
                        socket.sendCommand('EHLO', connection.local.host)
                    })
                    socket.sendCommand('STARTTLS')
                    return
                } else if (/^AUTH /.test(response[i])) {
                    // Parse supported AUTH methods
                    const parse = /^AUTH (.+)$/.exec(response[i])
                    methods = parse[1].split(/\s+/)
                    connection.logdebug(self, `found supported AUTH methods: ${methods}`)
                    // Prefer PLAIN as it's easiest
                    if (methods.includes('PLAIN')) {
                        socket.sendCommand('AUTH', `PLAIN ${utils.base64(`\0${user}\0${passwd}`)}`)
                        return
                    } else if (methods.includes('LOGIN')) {
                        socket.sendCommand('AUTH', 'LOGIN')
                        return
                    } else {
                        // No compatible methods; abort...
                        connection.logdebug(self, 'no compatible AUTH methods')
                        socket.sendCommand('QUIT')
                        return
                    }
                }
            }
        }
        if (command === 'auth') {
            // Handle LOGIN
            if (code.startsWith('3') && response[0] === 'VXNlcm5hbWU6') {
                // Write to the socket directly to keep the state at 'auth'
                this.write(`${utils.base64(user)}\r\n`)
                response = []
                return
            } else if (code.startsWith('3') && response[0] === 'UGFzc3dvcmQ6') {
                this.write(`${utils.base64(passwd)}\r\n`)
                response = []
                return
            }
            if (code.startsWith('5')) {
                // Initial attempt failed; strip domain and retry.
                const u = /^([^@]+)@.+$/.exec(user)
                if (u) {
                    user = u[1]
                    if (methods.includes('PLAIN')) {
                        socket.sendCommand('AUTH', `PLAIN ${utils.base64(`\0${user}\0${passwd}`)}`)
                    } else if (methods.includes('LOGIN')) {
                        socket.sendCommand('AUTH', 'LOGIN')
                    }
                    return
                } else {
                    // Don't attempt any other hosts
                    authComplete = true
                }
            }
        }
        if (/^[345]/.test(code)) {
            // Got an unhandled error
            connection.logdebug(self, `error: ${line}`)
            socket.sendCommand('QUIT')
            return
        }
        switch (command) {
            case 'starttls':
                this.upgrade({ key, cert })
                break
            case 'connect':
                socket.sendCommand('EHLO', connection.local.host)
                break
            case 'auth':
                // AUTH was successful
                authComplete = true
                authSuccess = true
                socket.sendCommand('QUIT')
                break
            case 'ehlo':
            case 'helo':
            case 'quit':
                socket.end()
                break
            default:
                throw new Error(`[auth/auth_proxy] unknown command: ${command}`)
        }
    })
}

const plugin = { checkPlainPasswd, hookCapabilities, loadTlsIni, register, tryAuthProxy }
export default plugin
