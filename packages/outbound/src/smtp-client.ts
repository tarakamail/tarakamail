const api = {}
import eventsModule from 'node:events'
import ipaddrJsmodule from 'ipaddr.js'
import netUtilsmodule from '@tarakamail/core/net'
import utilsModule from '@tarakamail/core/utils'
import tlsSocketmodule from '@tarakamail/core/tls-socket'
import loggerModule from '@tarakamail/core/logger'

// SMTP client object and class. This allows every part of the client
// protocol to be hooked for different levels of control, such as
// smtp_forward and smtp_proxy queue plugins.
// It can use HostPool to get a connection to a pool of
// possible hosts in the configuration value "forwarding_host_pool", rather
// than a bunch of connections to a single host from the configuration values
// in "host" and "port" (see host_pool.js).

const events = eventsModule

const ipaddr = ipaddrJsmodule
const netUtils = netUtilsmodule
const utils = utilsModule

const tlsSocket = tlsSocketmodule
const logger = loggerModule
const HostPool = netUtils.HostPool

const smtpRegexp = /^(\d{3})([ -])(.*)/
const STATE = {
    IDLE: 1,
    ACTIVE: 2,
    RELEASED: 3,
    DESTROYED: 4,
}

class SMTPClient extends events.EventEmitter {
    constructor(opts = {}) {
        super()
        this.uuid = utils.uuid()
        this.connectTimeout = parseInt(opts.connectTimeout) || 30
        this.socket = opts.socket || this.getSocket(opts)
        this.socket.setTimeout(this.connectTimeout * 1000)
        this.socket.setKeepAlive(true)
        this.state = STATE.IDLE
        this.command = 'greeting'
        this.response = []
        this.connected = false
        this.authenticating = false
        this.authenticated = false
        this.authCapabilities = []
        this.host = opts.host
        this.port = opts.port
        this.smtputf8 = false

        const client = this

        client.socket.on('line', (line) => {
            client.emit('server_protocol', line)
            const matches = smtpRegexp.exec(line)
            if (!matches) {
                client.emit('error', `${client.uuid}: Unrecognized response from upstream server: ${line}`)
                client.destroy()
                return
            }

            const code = matches[1]
            const cont = matches[2]
            const msg = matches[3]

            client.response.push(msg)
            if (cont !== ' ') return

            if (client.command === 'auth' || client.authenticating) {
                logger.info(
                    `SERVER RESPONSE, CLIENT ${client.command}, authenticating=${client.authenticating},code=${code},cont=${cont},msg=${msg}`,
                )
                if (
                    /^3/.test(code) &&
                    (msg === 'VXNlcm5hbWU6' || msg === 'dXNlcm5hbWU6') // Workaround ill-mannered SMTP servers (namely smtp.163.com)
                ) {
                    client.emit('auth_username')
                    return
                }
                if (/^3/.test(code) && msg === 'UGFzc3dvcmQ6') {
                    client.emit('auth_password')
                    return
                }
                if (/^2/.test(code) && client.authenticating) {
                    logger.info('AUTHENTICATED')
                    client.authenticating = false
                    client.authenticated = true
                    client.emit('auth')
                    return
                }
            }

            if (client.command === 'ehlo') {
                if (code.match(/^5/)) {
                    // Handle fallback to HELO if EHLO is rejected
                    client.emit('greeting', 'HELO')
                    return
                }
                client.emit('capabilities')
                if (client.command !== 'ehlo') {
                    return
                }
            }

            if (client.command === 'xclient' && /^5/.test(code)) {
                // XCLIENT command was rejected (no permission?)
                // Carry on without XCLIENT
                client.command = 'helo'
            } else if (/^[45]/.test(code)) {
                client.emit('bad_code', code, client.response.join(' '))
                if (client.state !== STATE.ACTIVE) {
                    return
                }
            }

            if (/^441/.test(code)) {
                if (/Connection timed out/i.test(msg)) {
                    client.destroy()
                }
            }

            switch (client.command) {
                case 'xclient':
                    client.xclient = true
                    client.emit('xclient', 'EHLO')
                    break
                case 'starttls':
                    client.upgrade(client.tlsOptions)
                    break
                case 'greeting':
                    client.connected = true
                    client.emit('greeting', 'EHLO')
                    break
                case 'ehlo':
                    client.emit('helo')
                    break
                case 'helo':
                case 'mail':
                case 'rcpt':
                case 'data':
                case 'dot':
                case 'rset':
                case 'auth':
                    client.emit(client.command)
                    break
                case 'quit':
                    client.emit('quit')
                    client.destroy()
                    break
                default:
                    throw new Error(`Unknown command: ${client.command}`)
            }
        })

        client.socket.on('connect', () => {
            // Replace connection timeout with idle timeout
            client.socket.setTimeout((opts.idleTimeout || 300) * 1000)
            if (!client.socket.remoteAddress) {
                // "Value may be undefined if the socket is destroyed"
                logger.debug('socket.remoteAddress undefined')
                return
            }
            client.remoteIp = ipaddr.process(client.socket.remoteAddress).toString()
        })

        function closed(msg) {
            return (error) => {
                if (!error) error = ''

                // error is e.g. "Error: connect ECONNREFUSED"
                const errMsg = `${client.uuid}: [${client.host}:${client.port}] SMTP connection ${msg} ${error}`

                /* eslint-disable no-fallthrough */
                switch (client.state) {
                    case STATE.ACTIVE:
                        client.emit('error', errMsg)
                    case STATE.IDLE:
                    case STATE.RELEASED:
                        client.destroy()
                        break
                    case STATE.DESTROYED:
                        if (msg === 'errored' || msg === 'timed out') {
                            client.emit('connection-error', errMsg)
                        }
                        break
                    default:
                }

                logger.debug(`[smtp_client] ${errMsg} (state=${client.state})`)
            }
        }

        client.socket.on('error', closed('errored'))
        client.socket.on('timeout', closed('timed out'))
        client.socket.on('close', closed('closed'))
        client.socket.on('end', closed('ended'))
    }

    loadTlsOptions(opts = {}) {
        this.tlsOptions = { servername: this.host, ...opts }
    }

    sendCommand(command, data) {
        const line = command === 'dot' ? '.' : command + (data ? ` ${data}` : '')
        this.emit('client_protocol', line)
        this.command = command.toLowerCase()
        this.response = []
        this.socket.write(`${line}\r\n`)
    }

    startData(data) {
        this.response = []
        this.command = 'dot'
        data.pipe(this.socket, {
            dotStuffed: false,
            endingDot: true,
            end: false,
        })
    }

    release() {
        if (this.state === STATE.DESTROYED) return
        const listeners = [
            'auth',
            'bad_code',
            'capabilities',
            'client_protocol',
            'connection-error',
            'data',
            'dot',
            'error',
            'greeting',
            'helo',
            'mail',
            'rcpt',
            'rset',
            'server_protocol',
            'xclient',
        ]
        logger.debug(`[smtp_client] ${this.uuid} releasing, state=${this.state}`)
        for (const l of listeners) {
            this.removeAllListeners(l)
        }

        if (this.connected) this.sendCommand('QUIT')
        this.destroy()
    }

    destroy() {
        if (this.state === STATE.DESTROYED) return
        this.state = STATE.DESTROYED
        this.socket.destroy()
    }

    upgrade(tlsOptions) {
        this.socket.upgrade(tlsOptions, (verified, verifyError, cert, cipher) => {
            logger.info(
                `secured:${
                    cipher ? ` cipher=${cipher.name} version=${cipher.version}` : ''
                } verified=${verified}${verifyError ? ` error="${verifyError}"` : ''}${
                    cert?.subject ? ` cn="${cert.subject.CN}" organization="${cert.subject.O}"` : ''
                }${cert?.issuer ? ` issuer="${cert.issuer.O}"` : ''}${
                    cert?.validTo ? ` expires="${cert.validTo}"` : ''
                }${cert?.fingerprint ? ` fingerprint=${cert.fingerprint}` : ''}`,
            )
        })
    }

    isDeadSender(plugin, connection) {
        if (connection?.transaction) return false

        // This likely means the sender went away on us, cleanup.
        connection.logwarn(plugin, 'transaction went away, releasing smtp_client')
        this.release()
        return true
    }

    getSocket(opts) {
        const socket = tlsSocket.connect({
            host: opts.host,
            port: opts.port,
            timeout: this.connectTimeout,
        })
        netUtils.addLineProcessor(socket)
        return socket
    }
}

api.smtpClient = SMTPClient

// Get a smtp_client for the given attributes.
// used only in testing
api.getClient = (server, callback, opts = {}) => {
    const smtpClient = new SMTPClient(opts)
    logger.debug(`[smtp_client] uuid=${smtpClient.uuid} host=${opts.host} port=${opts.port} created`)
    callback(smtpClient)
}

api.onCapabilitiesOutbound = (smtpClient, secured, connection, config, onSecured) => {
    for (const line in smtpClient.response) {
        if (/^XCLIENT/.test(smtpClient.response[line])) {
            if (!smtpClient.xclient) {
                smtpClient.sendCommand('XCLIENT', `ADDR=${connection.remote.ip}`)
                return
            }
        }

        if (/^SMTPUTF8/.test(smtpClient.response[line])) {
            smtpClient.smtputf8 = true
        }

        if (/^STARTTLS/.test(smtpClient.response[line]) && !secured) {
            let hostBanned = false
            let serverBanned = false

            // Check if there are any banned TLS hosts
            if (smtpClient.tlsOptions.noTlsHosts) {
                // If there are check if these hosts are in the blacklist
                hostBanned = netUtils.ipInList(smtpClient.tlsOptions.noTlsHosts, config.host)
                serverBanned = netUtils.ipInList(smtpClient.tlsOptions.noTlsHosts, smtpClient.remoteIp)
            }

            if (!hostBanned && !serverBanned && config.enableTls) {
                smtpClient.socket.on('secure', onSecured)
                smtpClient.secured = false // have to wait in forward plugin before we can do auth, even if capabilities are there on first EHLO
                smtpClient.sendCommand('STARTTLS')
                return
            }
        }

        let authMatches = smtpClient.response[line].match(/^AUTH (.*)$/)
        if (authMatches) {
            smtpClient.authCapabilities = []
            authMatches = authMatches[1].split(' ')
            for (const authMatch of authMatches) {
                smtpClient.authCapabilities.push(authMatch.toLowerCase())
            }
        }
    }
}

// Get a smtp_client for the given attributes and set up the common
// config and listeners for plugins. This is what smtp_proxy and
// smtp_forward have in common.
api.getClientPlugin = (plugin, connection, c, callback) => {
    // c = config
    // Merge in authentication settings from smtp_forward/proxy.ini if present
    // FIXME: config.auth could be changed when API isn't frozen
    if (c.authType || c.authUser || c.authPass) {
        c.auth = {
            type: c.authType,
            user: c.authUser,
            pass: c.authPass,
        }
    }

    const hostport = getHostport(connection, c)
    const smtpClient = new SMTPClient(hostport)
    logger.info(`[smtp_client] uuid=${smtpClient.uuid} host=${hostport.host} port=${hostport.port} created`)

    connection.logdebug(plugin, `Got smtp_client: ${smtpClient.uuid}`)

    let secured = false

    smtpClient.loadTlsOptions(plugin.tlsOptions)

    smtpClient.callNext = function (retval, msg) {
        if (this.next) {
            const { next } = this
            delete this.next
            next(retval, msg)
        }
    }

    smtpClient.on('client_protocol', (line) => {
        // Don't leak SASL credentials (e.g. AUTH PLAIN <base64>) into
        // protocol logs.
        const safe = String(line).replace(/^(AUTH\s+\S+\s+).+$/i, '$1[redacted]')
        connection.logprotocol(plugin, `C: ${safe}`)
    })

    smtpClient.on('server_protocol', (line) => {
        connection.logprotocol(plugin, `S: ${line}`)
    })

    function helo(command) {
        if (smtpClient.xclient) {
            smtpClient.sendCommand(command, connection.hello.host)
        } else {
            smtpClient.sendCommand(command, connection.local.host)
        }
    }
    smtpClient.on('greeting', helo)
    smtpClient.on('xclient', helo)

    function onSecured() {
        if (secured) return
        secured = true
        smtpClient.secured = true
        smtpClient.emit('greeting', 'EHLO')
    }

    smtpClient.on('capabilities', () => {
        api.onCapabilitiesOutbound(smtpClient, secured, connection, c, onSecured)
    })

    smtpClient.on('helo', () => {
        if (!c.auth || smtpClient.authenticated) {
            if (smtpClient.isDeadSender(plugin, connection)) return

            smtpClient.sendCommand('MAIL', `FROM:${connection.transaction.mailFrom.format(!smtpClient.smtputf8)}`)
            return
        }

        if (c.auth.type === null || typeof c.auth.type === 'undefined') return // Ignore blank
        const authType = c.auth.type.toLowerCase()
        // This listener runs from the socket line handler; an uncaught
        // throw here crashes the forwarding worker. Route failures
        // through the existing smtp_client 'error' flow (logwarn +
        // call_next) so a misconfigured/hostile upstream degrades to a
        // normal SMTP error path instead.
        if (!smtpClient.authCapabilities.includes(authType)) {
            return smtpClient.emit(
                'error',
                `Auth type "${authType}" not supported by server (supports: ${smtpClient.authCapabilities.join(',')})`,
            )
        }
        switch (authType) {
            case 'plain':
                if (!c.auth.user || !c.auth.pass) {
                    return smtpClient.emit('error', 'Must include auth.user and auth.pass for PLAIN auth.')
                }
                logger.debug(`[smtp_client] uuid=${smtpClient.uuid} authenticating as "${c.auth.user}"`)
                smtpClient.sendCommand(
                    'AUTH',
                    `PLAIN ${utils.base64(`${c.auth.user}\0${c.auth.user}\0${c.auth.pass}`)}`,
                )
                break
            case 'cram-md5':
                return smtpClient.emit('error', `AUTH ${authType} not implemented`)
            default:
                return smtpClient.emit('error', `Unknown AUTH type: ${authType}`)
        }
    })

    smtpClient.on('auth', () => {
        // if authentication has been handled by plugin(s)
        if (smtpClient.authenticating) return

        if (smtpClient.isDeadSender(plugin, connection)) return

        smtpClient.authenticated = true
        smtpClient.sendCommand('MAIL', `FROM:${connection.transaction.mailFrom.format(!smtpClient.smtputf8)}`)
    })

    // these errors only get thrown when the connection is still active
    smtpClient.on('error', (msg) => {
        connection.logwarn(plugin, msg)
        smtpClient.callNext()
    })

    // these are the errors thrown when the connection is dead
    smtpClient.on('connection-error', (error) => {
        // error contains e.g. "Error: connect ECONNREFUSE"
        logger.error(`backend failure: ${smtpClient.host}:${smtpClient.port} - ${error}`)
        const { hostPool } = connection.server.notes
        // only exists for if forwarding_host_pool is set in the config
        if (hostPool) {
            hostPool.failed(smtpClient.host, smtpClient.port)
        }
        smtpClient.callNext()
    })

    if (smtpClient.connected) {
        if (smtpClient.xclient) {
            smtpClient.sendCommand('XCLIENT', `ADDR=${connection.remote.ip}`)
        } else {
            smtpClient.emit('helo')
        }
    }

    callback(null, smtpClient)
}

function getHostport(connection, cfg) {
    const server = connection.server
    if (cfg.forwardingHostPool) {
        if (!server.notes.hostPool) {
            connection.logwarn(`creating host_pool from ${cfg.forwardingHostPool}`)
            server.notes.hostPool = new HostPool(
                cfg.forwardingHostPool, // 1.2.3.4:420, 5.6.7.8:420
                cfg.deadForwardingHostRetrySecs,
                { logger },
            )
        }

        const host = server.notes.hostPool.getHost()
        if (host) return host // { host: 1.2.3.4, port: 567 }

        logger.error('[smtp_client] no backend hosts in pool!')
        throw new Error('no backend hosts found in pool!')
    }

    if (cfg.host && cfg.port) return { host: cfg.host, port: cfg.port }

    logger.warn('[smtp_client] forwarding_host_pool or host and port were not found in config file')
    throw new Error('You must specify either forwarding_host_pool or host and port')
}

export default api
const exportedSmtpClient = api.smtpClient
export { exportedSmtpClient as smtpClient }
const exportedGetClient = api.getClient
export { exportedGetClient as getClient }
const exportedOncapabilitiesoutbound = api.onCapabilitiesOutbound
export { exportedOncapabilitiesoutbound as onCapabilitiesOutbound }
const exportedGetClientPlugin = api.getClientPlugin
export { exportedGetClientPlugin as getClientPlugin }
