const api = {}
import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'
import dnsModule from 'node:dns'
import osModule from 'node:os'
import pathModule from 'node:path'
import ipaddrJsmodule from 'ipaddr.js'
import configModule from '@tarakamail/config'
import constantsModule from '@tarakamail/core/constants'
import netUtilsmodule from '@tarakamail/core/net'
import notesModule from '@tarakamail/core/notes'
import utilsModule from '@tarakamail/core/utils'
import emailAddressmodule from '@tarakamail/core/address'
import resultsModule from '@tarakamail/core/results'
import loggerModule from './logger'
import transactionModule from './transaction'
import pluginsModule from './plugins'
import outboundModule from './outbound'
const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)




// a single connection

const dns = dnsModule
const os = osModule
const path = pathModule
const packageRoot = path.resolve(__dirname, '..')

// npm libs
const ipaddr = ipaddrJsmodule
const config = configModule.moduleConfig(packageRoot)
const constants = constantsModule
const netUtils = netUtilsmodule
const Notes = notesModule
const utils = utilsModule
const { Address } = emailAddressmodule
const ResultStore = resultsModule

// Haraka libs
const logger = loggerModule
const trans = transactionModule
const plugins = pluginsModule
const rfc1869 = utils.rfc1869
const outbound = outboundModule

const states = constants.connection.state
let serverApi

const cfg = config.get('connection.ini', {
    booleans: [
        '-main.strict_rfc1869',
        '-main.postel',
        '+main.smtputf8',
        '+headers.add_received',
        '+headers.show_version',
        '+headers.clean_auth_results',
    ],
})

class Connection {
    constructor(client, server) {
        this.client = client
        this.server = server
        const listenerRuntime = server.runtime
        this.runtime = listenerRuntime ?? serverApi
        this.plugins = this.runtime?.plugins ?? plugins
        this.outbound = this.runtime?.outbound ?? outbound
        this.config = this.runtime?.config ?? config
        this.cfg = listenerRuntime?.connection?.cfg?.headers
            ? listenerRuntime.connection.cfg
            : cfg

        this.local = {
            ip: null,
            port: null,
            host: netUtils.getPrimaryHostName(),
            info: 'Haraka',
        }
        this.remote = {
            ip: null,
            port: null,
            host: null,
            info: null,
            closed: false,
            isPrivate: false,
            isLocal: false,
        }
        this.hello = {
            host: null,
            verb: null,
        }
        this.tls = {
            enabled: false,
            advertised: false,
            verified: false,
            cipher: {},
        }
        this.proxy = {
            allowed: false,
            ip: null,
            type: null,
            timer: null,
        }
        this.set('tls', 'enabled', !!server.hasTls)

        this.currentData = null
        this.currentLine = null
        this.state = states.PAUSE
        this.encoding = 'utf8'
        this.prevState = null
        this.loopCode = null
        this.loopMsg = null
        this.uuid = utils.uuid()
        this.notes = new Notes()
        this.transaction = null
        this.tranCount = 0
        this.capabilities = null
        this.earlyTalker = false
        this.pipelining = false
        this._relaying = false
        this.esmtp = false
        this.lastResponse = null
        this.hooksToRun = []
        this.startTime = Date.now()
        this.lastReject = ''
        this.totalbytes = 0
        this.rcptCount = {
            accept: 0,
            tempfail: 0,
            reject: 0,
        }
        this.msgCount = {
            accept: 0,
            tempfail: 0,
            reject: 0,
        }
        this.results = new ResultStore(this)
        this.errors = 0
        this.lastRcptMsg = null
        this.hook = null
        if (this.cfg.headers.showVersion) {
            this.local.info += `/${utils.getVersion(packageRoot)}`
        }
        Connection.setupClient(this)
    }
    static setupClient(self) {
        const ip = self.client.remoteAddress
        if (!ip) {
            self.logdebug('setupClient got no IP address for this connection!')
            self.client.destroy()
            return
        }

        const localAddr = self.server.address()
        self.set('local', 'ip', ipaddr.process(self.client.localAddress || localAddr.address).toString())
        self.set('local', 'port', self.client.localPort || localAddr.port)
        self.results.add({ name: 'local' }, self.local)

        self.set('remote', 'ip', ipaddr.process(ip).toString())
        self.set('remote', 'port', self.client.remotePort)
        self.results.add({ name: 'remote' }, self.remote)

        self.lognotice('connect', {
            ip: self.remote.ip,
            port: self.remote.port,
            localIp: self.local.ip,
            localPort: self.local.port,
        })

        if (!self.client.on) return

        const logData = { ip: self.remote.ip }
        if (self.remote.host) logData.host = self.remote.host

        self.client.on('end', () => {
            if (self.state >= states.DISCONNECTING) return
            self.remote.closed = true
            self.loginfo('client half closed connection', logData)
            self.fail()
        })

        self.client.on('close', () => {
            if (self.state >= states.DISCONNECTING) return
            self.remote.closed = true
            self.loginfo('client dropped connection', logData)
            self.fail()
        })

        self.client.on('error', (err) => {
            if (self.state >= states.DISCONNECTING) return
            self.loginfo(`client connection error: ${err}`, logData)
            self.fail()
        })

        self.client.on('timeout', () => {
            // FIN has sent, when timeout just destroy socket
            if (self.state >= states.DISCONNECTED) {
                self.client.destroy()
                self.loginfo(`timeout, destroy socket (state:${self.state})`)
                return
            }
            if (self.state >= states.DISCONNECTING) return
            self.respond(421, 'timeout', () => {
                self.fail('client connection timed out', logData)
            })
        })

        self.client.on('data', (data) => {
            self.processData(data)
        })

        // SMTPS pre-parser state: proxy means the PROXY line was already consumed;
        // peer_allowed means a trusted PROXY peer sent direct TLS instead.
        const smtps = self.client.harakaSmtps
        if (smtps?.proxy) {
            self.proxy.allowed = true
            return
        }

        if (smtps?.peerAllowed) {
            self.plugins.runHooks('connect_init', self)
            return
        }

        if (netUtils.isHaproxyAllowed(self.remote.ip)) {
            self.proxy.allowed = true
            // Wait for PROXY command
            self.proxy.timer = setTimeout(() => {
                self.respond(421, 'PROXY timeout', () => {
                    self.disconnect()
                })
            }, 30 * 1000)
        } else {
            self.plugins.runHooks('connect_init', self)
        }
    }
    setTLS(obj) {
        this.set('hello', 'host', undefined)
        this.set('tls', 'enabled', true)
        for (const t of ['cipher', 'verified', 'verifyError', 'peerCertificate']) {
            if (obj[t] === undefined) continue
            this.set('tls', t, obj[t])
        }
        // prior to 2017-07, authorized and verified were both used. Verified
        // seems to be the more common and has the property updated in the
        // tls object. However, authorized has been up-to-date in the notes. Store
        // in both, for backwards compatibility.
        this.notes.tls = {
            authorized: obj.verified, // legacy name
            authorizationError: obj.verifyError,
            cipher: obj.cipher,
            peerCertificate: obj.peerCertificate,
        }
    }
    set(propStr, val) {
        if (arguments.length === 3) {
            propStr = `${arguments[0]}.${arguments[1]}`
            val = arguments[2]
        }

        const pathParts = propStr.split('.')
        let loc = this
        for (let i = 0; i < pathParts.length; i++) {
            const part = pathParts[i]
            if (part === '__proto__' || part === 'constructor') continue

            // while another part remains
            if (i < pathParts.length - 1) {
                if (loc[part] === undefined) loc[part] = {} // initialize
                loc = loc[part] // descend
                continue
            }

            // last part, so assign the value
            loc[part] = val
        }

        // Set is_private, is_local automatically when remote.ip is set
        if (propStr === 'remote.ip') {
            this.set('remote.isLocal', netUtils.isLocalIp(this.remote.ip))
            if (this.remote.isLocal) {
                this.set('remote.isPrivate', true)
            } else {
                this.set('remote.isPrivate', netUtils.isPrivateIp(this.remote.ip))
            }
        }
    }
    get(propStr) {
        return propStr.split('.').reduce((prev, curr) => {
            return prev ? prev[curr] : undefined
        }, this)
    }
    set relaying(val) {
        if (this.transaction) {
            this.transaction._relaying = val
        } else {
            this._relaying = val
        }
    }
    get relaying() {
        if (this.transaction && '_relaying' in this.transaction) return this.transaction._relaying
        return this._relaying
    }
    processLine(line) {
        if (this.state >= states.DISCONNECTING) {
            if (logger.wouldLog(logger.LOGPROTOCOL)) {
                this.logprotocol(`C: (after-disconnect): ${this.currentLine}`, {
                    state: this.state,
                })
            }
            this.loginfo(`data after disconnect from ${this.remote.ip}`)
            return
        }

        if (this.state === states.DATA) {
            if (logger.wouldLog(logger.LOGDATA)) {
                this.logdata(`C: ${line}`)
            }
            this.accumulateData(line)
            return
        }

        this.currentLine = line.toString(this.encoding).replace(/\r?\n/, '')
        if (logger.wouldLog(logger.LOGPROTOCOL)) {
            this.logprotocol(`C: ${this.currentLine}`, { state: this.state })
        }

        // Check for non-ASCII characters
        /* eslint no-control-regex: 0 */
        if (/[^\x00-\x7F]/.test(this.currentLine)) {
            // See if this is a TLS handshake
            const buf = Buffer.from(this.currentLine.slice(0, 3), 'binary')
            if (
                buf[0] === 0x16 &&
                buf[1] === 0x03 &&
                (buf[2] === 0x00 || buf[2] === 0x01) // SSLv3/TLS1.x format
            ) {
                // Nuke the current input buffer to prevent processing further input
                this.currentData = null
                this.respond(501, 'SSL attempted over a non-SSL socket')
                this.disconnect()
                return
            } else if (this.hello.verb == 'HELO') {
                return this.respond(501, 'Syntax error (8-bit characters not allowed)')
            }
        }

        if (this.state === states.CMD) {
            this.state = states.pauseSmtp
            const matches = /^([^ ]*)( +(.*))?$/.exec(this.currentLine)
            if (!matches) {
                return this.plugins.runHooks('unrecognized_command', this, [this.currentLine])
            }
            const cmd = matches[1]
            const command = cmd.toLowerCase()
            const method = `cmd${command[0].toUpperCase() + command.slice(1)}`
            const remaining = matches[3] || ''
            if (this[method]) {
                try {
                    this[method](remaining)
                } catch (err) {
                    if (err.stack) {
                        this.logerror(`${method} failed: ${err}`)
                        for (const line of err.stack.split('\n')) this.logerror(line)
                    } else {
                        this.logerror(`${method} failed: ${err}`)
                    }
                    this.respond(421, 'Internal Server Error', () => {
                        this.disconnect()
                    })
                }
            } else {
                // unrecognized command
                this.plugins.runHooks('unrecognized_command', this, [cmd, remaining])
            }
        } else if (this.state === states.LOOP) {
            // Allow QUIT
            if (this.currentLine.toUpperCase() === 'QUIT') {
                this.state = states.pauseSmtp
                this.cmdQuit()
            } else {
                this.respond(this.loopCode, this.loopMsg)
            }
        } else if (this.state === states.pauseSmtp) {
            // Do nothing
        } else {
            throw new Error(`unknown state ${this.state}`)
        }
    }
    processData(data) {
        if (this.state >= states.DISCONNECTING) {
            this.loginfo(`data after disconnect from ${this.remote.ip}`)
            return
        }

        if (!this.currentData || !this.currentData.length) {
            this.currentData = data
        } else {
            // Data left over in buffer
            const buf = Buffer.concat([this.currentData, data], this.currentData.length + data.length)
            this.currentData = buf
        }

        this._processData()
    }
    _processData() {
        // We *must* detect disconnected connections here as the state
        // only transitions to states.CMD in the respond function below.
        // Otherwise if multiple commands are pipelined and then the
        // connection is dropped; we'll end up in the function forever.
        if (this.state >= states.DISCONNECTING) return

        let maxlength
        if (this.state === states.pauseData || this.state === states.DATA) {
            maxlength = this.cfg.max.dataLineLength
        } else {
            maxlength = this.cfg.max.lineLength
        }

        let offset
        while (this.currentData && (offset = utils.indexOfLF(this.currentData, maxlength)) !== -1) {
            if (this.state === states.pauseData) {
                return
            }
            let thisLine = this.currentData.slice(0, offset + 1)
            // Hack: bypass this code to allow HAProxy's PROXY extension
            const proxyStart = this.proxy.allowed && /^PROXY /.test(thisLine)
            if (this.state === states.PAUSE && proxyStart) {
                if (this.proxy.timer) clearTimeout(this.proxy.timer)
                this.state = states.CMD
                this.currentData = this.currentData.slice(thisLine.length)
                this.processLine(thisLine)
            }
            // Detect early_talker but allow PIPELINING extension (ESMTP)
            else if ((this.state === states.PAUSE || this.state === states.pauseSmtp) && !this.esmtp) {
                // Allow EHLO/HELO to be pipelined with PROXY
                if (this.proxy.allowed && /^(?:EH|HE)LO /i.test(thisLine)) return
                if (!this.earlyTalker) {
                    thisLine = thisLine.toString().replace(/\r?\n/, '')
                    this.logdebug('[early_talker]', {
                        state: this.state,
                        esmtp: this.esmtp,
                        line: thisLine,
                    })
                }
                this.earlyTalker = true
                setImmediate(() => {
                    this._processData()
                })
                break
            } else if ((this.state === states.PAUSE || this.state === states.pauseSmtp) && this.esmtp) {
                let valid = true
                const cmd = thisLine.toString('ascii').slice(0, 4).toUpperCase()
                switch (cmd) {
                    case 'RSET':
                    case 'MAIL':
                    case 'SEND':
                    case 'SOML':
                    case 'SAML':
                    case 'RCPT':
                        // These can be anywhere in the group
                        break
                    default:
                        // Anything else *MUST* be the last command in the group
                        if (thisLine.length !== this.currentData.length) {
                            valid = false
                        }
                        break
                }
                if (valid) {
                    // Valid PIPELINING
                    // We *don't want to process this yet otherwise the
                    // current_data buffer will be lost.  The respond()
                    // function will call this function again once it
                    // has reset the state back to states.CMD and this
                    // ensures that we only process one command at a
                    // time.
                    this.pipelining = true
                    this.logdebug(`pipeline: ${thisLine}`)
                } else {
                    // Invalid pipeline sequence
                    // Treat this as early talker
                    if (!this.earlyTalker) {
                        this.logdebug('[early_talker]', {
                            state: this.state,
                            esmtp: this.esmtp,
                            line: thisLine,
                        })
                    }
                    this.earlyTalker = true
                    setImmediate(() => {
                        this._processData()
                    })
                }
                break
            } else {
                this.currentData = this.currentData.slice(thisLine.length)
                this.processLine(thisLine)
            }
        }

        if (
            this.currentData &&
            this.currentData.length > maxlength &&
            utils.indexOfLF(this.currentData, maxlength) === -1
        ) {
            if (this.state !== states.DATA && this.state !== states.pauseData) {
                // In command mode, reject:
                this.client.pause()
                this.currentData = null
                return this.respond(521, 'Command line too long', () => {
                    this.disconnect()
                })
            } else {
                this.loginfo(`DATA line length (${this.currentData.length}) exceeds limit of ${maxlength} bytes`)
                this.transaction.notes.dataLineLengthExceeded = true
                const b = Buffer.concat(
                    [
                        this.currentData.slice(0, maxlength - 2),
                        Buffer.from('\r\n ', 'utf8'),
                        this.currentData.slice(maxlength - 2),
                    ],
                    this.currentData.length + 3,
                )
                this.currentData = b
                return this._processData()
            }
        }
    }
    respond(code, msg, func) {
        let uuid = ''
        let messages

        if (this.state === states.DISCONNECTED) {
            if (func) func()
            return
        }
        // Check to see if DSN object was passed in
        if (typeof msg === 'object' && msg.constructor.name === 'DSN') {
            // Override
            code = msg.code
            msg = msg.reply
        }

        if (!Array.isArray(msg)) {
            messages = msg.toString().split(/\n/)
        } else {
            messages = msg.slice()
        }
        messages = messages.filter((msg2) => /\S/.test(msg2))

        // Multiline AUTH PLAIN as in RFC-4954 page 8.
        if (code === 334 && !messages.length) {
            messages = [' ']
        }

        if (code >= 400) {
            this.lastReject = `${code} ${messages.join(' ')}`
            if (this.cfg.uuid.denyChars) {
                uuid = (this.transaction || this).uuid
                if (this.cfg.uuid.denyChars > 1) {
                    uuid = uuid.slice(0, this.cfg.uuid.denyChars)
                }
            }
        }

        let mess
        let buf = ''
        const hostname = os.hostname().split('.').shift()
        const _uuid = uuid ? `[${uuid}@${hostname}] ` : ''

        while ((mess = messages.shift())) {
            const line = `${code}${messages.length ? '-' : ' '}${_uuid}${mess}`
            this.logprotocol(`S: ${line}`)
            buf = `${buf}${line}\r\n`
        }

        if (this.client.write === undefined) return buf // testing

        try {
            this.client.write(buf)
        } catch (err) {
            return this.fail(`Writing response: ${buf} failed: ${err}`)
        }

        // Store the last response
        this.lastResponse = buf

        // Don't change loop state
        if (this.state !== states.LOOP) {
            this.state = states.CMD
        }

        // Run optional closure before handling and further commands
        if (func) func()

        // Process any buffered commands (PIPELINING)
        this._processData()
    }
    fail(err, errData) {
        if (err) this.logwarn(err, errData)
        this.hooksToRun = []
        this.disconnect()
    }
    disconnect() {
        if (this.state >= states.DISCONNECTING) return
        this.state = states.DISCONNECTING
        this.currentData = null // don't process any more data we have already received
        this.resetTransaction(() => {
            this.plugins.runHooks('disconnect', this)
        })
    }
    disconnectRespond() {
        const logdetail = {
            ip: this.remote.ip,
            rdns: this.remote.host ? this.remote.host : '',
            helo: this.hello.host ? this.hello.host : '',
            relay: this.relaying ? 'Y' : 'N',
            early: this.earlyTalker ? 'Y' : 'N',
            esmtp: this.esmtp ? 'Y' : 'N',
            tls: this.tls.enabled ? 'Y' : 'N',
            pipe: this.pipelining ? 'Y' : 'N',
            errors: this.errors,
            txns: this.tranCount,
            rcpts: `${this.rcptCount.accept}/${this.rcptCount.tempfail}/${this.rcptCount.reject}`,
            msgs: `${this.msgCount.accept}/${this.msgCount.tempfail}/${this.msgCount.reject}`,
            bytes: this.totalbytes,
            lr: this.lastReject ? this.lastReject : '',
            time: (Date.now() - this.startTime) / 1000,
        }

        this.results.add(
            { name: 'disconnect' },
            {
                duration: (Date.now() - this.startTime) / 1000,
            },
        )
        this.lognotice('disconnect', logdetail)
        this.state = states.DISCONNECTED
        this.client.end()
    }
    getCapabilities() {
        return []
    }
    tranUuid() {
        this.tranCount++
        return `${this.uuid}.${this.tranCount}`
    }
    resetTransaction(cb) {
        this.results.add(
            { name: 'reset' },
            {
                duration: (Date.now() - this.startTime) / 1000,
            },
        )
        if (this.transaction && this.transaction.resetting === false) {
            // Pause connection to allow the hook to complete
            this.pause()
            this.transaction.resetting = true
            this.plugins.runHooks('reset_transaction', this, cb)
        } else {
            this.transaction = null
            if (cb) cb()
        }
    }
    resetTransactionRespond(retval, msg, cb) {
        if (this.transaction) {
            this.transaction.messageStream.destroy()
            this.transaction = null
        }
        if (cb) cb()
        // Allow the connection to continue
        this.resume()
    }
    initTransaction(cb) {
        this.resetTransaction(() => {
            this.transaction = trans.createTransaction(this.tranUuid(), cfg)
            // Catch any errors from the message_stream
            this.transaction.messageStream.on('error', (err) => {
                this.logcrit(`message_stream error: ${err.message}`)
                this.respond('421', 'Internal Server Error', () => {
                    this.disconnect()
                })
            })
            this.transaction.results = new ResultStore(this)
            if (cb) cb()
        })
    }
    loopRespond(code, msg) {
        if (this.state >= states.DISCONNECTING) return
        this.state = states.LOOP
        this.loopCode = code
        this.loopMsg = msg
        this.respond(code, msg)
    }
    pause() {
        if (this.state >= states.DISCONNECTING) return
        this.client.pause()
        if (this.state !== states.pauseData) this.prevState = this.state
        this.state = states.pauseData
    }
    resume() {
        if (this.state >= states.DISCONNECTING) return
        this.client.resume()
        if (this.prevState && this.state === states.pauseData) {
            this.state = this.prevState
        }
        this.prevState = null
        setImmediate(() => this._processData())
    }
    /////////////////////////////////////////////////////////////////////////////
    // SMTP Responses
    connectInitRespond() {
        this.logdebug('running connect_init_respond')
        this.plugins.runHooks('lookup_rdns', this)
    }
    lookupRdnsRespond(retval, msg) {
        switch (retval) {
            case constants.ok:
                this.set('remote', 'host', msg || 'Unknown')
                this.set('remote', 'info', this.remote.info || this.remote.host)
                this.plugins.runHooks('connect', this)
                break
            case constants.deny:
                this.loopRespond(554, msg || 'rDNS Lookup Failed')
                break
            case constants.denydisconnect:
            case constants.disconnect:
                this.respond(554, msg || 'rDNS Lookup Failed', () => {
                    this.disconnect()
                })
                break
            case constants.denysoft:
                this.loopRespond(421, msg || 'rDNS Temporary Failure')
                break
            case constants.denysoftdisconnect:
                this.respond(421, msg || 'rDNS Temporary Failure', () => {
                    this.disconnect()
                })
                break
            default:
                // BUG: dns.reverse throws on invalid input (and sometimes valid
                // input nodejs/node#47847). Also throws when empty results
                try {
                    dns.reverse(this.remote.ip, (err, domains) => {
                        this.rdnsResponse(err, domains)
                    })
                } catch (err) {
                    this.rdnsResponse(err, [])
                }
        }
    }
    rdnsResponse(err, domains) {
        if (err) {
            switch (err.code) {
                case dns.NXDOMAIN:
                case dns.NOTFOUND:
                    this.set('remote', 'host', 'NXDOMAIN')
                    break
                default:
                    this.set('remote', 'host', 'DNSERROR')
                    break
            }
        } else {
            this.set('remote', 'host', domains[0] || 'Unknown')
            this.results.add({ name: 'remote' }, this.remote)
        }
        this.set('remote', 'info', this.remote.info || this.remote.host)
        this.plugins.runHooks('connect', this)
    }
    unrecognizedCommandRespond(retval, msg) {
        switch (retval) {
            case constants.ok:
                // response already sent, cool...
                break
            case constants.nextHook:
                this.plugins.runHooks(msg, this)
                break
            case constants.deny:
                this.respond(500, msg || 'Unrecognized command')
                break
            case constants.denydisconnect:
            case constants.denysoftdisconnect:
                this.respond(retval === constants.denydisconnect ? 521 : 421, msg || 'Unrecognized command', () => {
                    this.disconnect()
                })
                break
            default:
                this.errors++
                this.respond(500, msg || 'Unrecognized command')
        }
    }
    connectRespond(retval, msg) {
        // RFC 5321 Section 4.3.2 states that the only valid SMTP codes here are:
        // 220 = Service ready
        // 554 = Transaction failed (no SMTP service here)
        // 421 = Service shutting down and closing transmission channel
        switch (retval) {
            case constants.deny:
                this.loopRespond(554, msg || 'Your mail is not welcome here')
                break
            case constants.denydisconnect:
            case constants.disconnect:
                this.respond(554, msg || 'Your mail is not welcome here', () => {
                    this.disconnect()
                })
                break
            case constants.denysoft:
                this.loopRespond(421, msg || 'Come back later')
                break
            case constants.denysoftdisconnect:
                this.respond(421, msg || 'Come back later', () => {
                    this.disconnect()
                })
                break
            default: {
                let greeting
                if (this.cfg.message.greeting?.length) {
                    // RFC5321 section 4.2
                    // Hostname/domain should appear after the 220
                    greeting = [...this.cfg.message.greeting]
                    greeting[0] = `${this.local.host} ESMTP ${greeting[0]}`
                    if (this.cfg.uuid.bannerChars) {
                        greeting[0] += ` (${this.uuid.slice(0, this.cfg.uuid.bannerChars)})`
                    }
                } else {
                    greeting = `${this.local.host} ESMTP ${this.local.info} ready`
                    if (this.cfg.uuid.bannerChars) {
                        greeting += ` (${this.uuid.slice(0, this.cfg.uuid.bannerChars)})`
                    }
                }
                this.respond(220, msg || greeting)
            }
        }
    }
    getRemote(prop) {
        switch (this.remote[prop]) {
            case 'NXDOMAIN':
            case 'DNSERROR':
            case '':
            case undefined:
            case null:
                return `[${this.remote.ip}]`
            default:
                return `${this.remote[prop]} [${this.remote.ip}]`
        }
    }
    heloRespond(retval, msg) {
        switch (retval) {
            case constants.deny:
                this.respond(550, msg || 'HELO denied', () => {
                    this.set('hello', 'verb', null)
                    this.set('hello', 'host', null)
                })
                break
            case constants.denydisconnect:
                this.respond(550, msg || 'HELO denied', () => {
                    this.disconnect()
                })
                break
            case constants.denysoft:
                this.respond(450, msg || 'HELO denied', () => {
                    this.set('hello', 'verb', null)
                    this.set('hello', 'host', null)
                })
                break
            case constants.denysoftdisconnect:
                this.respond(450, msg || 'HELO denied', () => {
                    this.disconnect()
                })
                break
            default:
                // RFC5321 section 4.1.1.1
                // Hostname/domain should appear after 250
                this.respond(250, `${this.local.host} Hello ${this.getRemote('host')}, ${this.cfg.message.helo}`)
        }
    }
    ehloRespond(retval, msg) {
        switch (retval) {
            case constants.deny:
                this.respond(550, msg || 'EHLO denied', () => {
                    this.set('hello', 'verb', null)
                    this.set('hello', 'host', null)
                })
                break
            case constants.denydisconnect:
                this.respond(550, msg || 'EHLO denied', () => {
                    this.disconnect()
                })
                break
            case constants.denysoft:
                this.respond(450, msg || 'EHLO denied', () => {
                    this.set('hello', 'verb', null)
                    this.set('hello', 'host', null)
                })
                break
            case constants.denysoftdisconnect:
                this.respond(450, msg || 'EHLO denied', () => {
                    this.disconnect()
                })
                break
            default: {
                // RFC5321 section 4.1.1.1
                // Hostname/domain should appear after 250

                const response = [
                    `${this.local.host} Hello ${this.getRemote('host')}, ${this.cfg.message.helo}`,
                    'PIPELINING',
                    '8BITMIME',
                ]

                if (this.cfg.main.smtputf8) response.push('SMTPUTF8')

                response.push(`SIZE ${this.cfg.max.bytes}`)

                this.capabilities = response

                this.plugins.runHooks('capabilities', this)
                this.esmtp = true
            }
        }
    }
    capabilitiesRespond() {
        this.respond(250, this.capabilities)
    }
    quitRespond(retval, msg) {
        this.respond(221, msg || `${this.local.host} ${this.cfg.message.close}`, () => {
            this.disconnect()
        })
    }
    vrfyRespond(retval, msg) {
        switch (retval) {
            case constants.deny:
                this.respond(550, msg || 'Access Denied', () => {
                    this.resetTransaction()
                })
                break
            case constants.denydisconnect:
                this.respond(550, msg || 'Access Denied', () => {
                    this.disconnect()
                })
                break
            case constants.denysoft:
                this.respond(450, msg || 'Lookup Failed', () => {
                    this.resetTransaction()
                })
                break
            case constants.denysoftdisconnect:
                this.respond(450, msg || 'Lookup Failed', () => {
                    this.disconnect()
                })
                break
            case constants.ok:
                this.respond(250, msg || 'User OK')
                break
            default:
                this.respond(252, "Just try sending a mail and we'll see how it turns out...")
        }
    }
    noopRespond(retval, msg) {
        switch (retval) {
            case constants.deny:
                this.respond(500, msg || 'Stop wasting my time')
                break
            case constants.denydisconnect:
                this.respond(500, msg || 'Stop wasting my time', () => {
                    this.disconnect()
                })
                break
            default:
                this.respond(250, 'OK')
        }
    }
    rsetRespond() {
        this.respond(250, 'OK', () => {
            this.resetTransaction()
        })
    }
    mailRespond(retval, msg) {
        if (!this.transaction) {
            this.logerror('mail_respond found no transaction!')
            return
        }
        const sender = this.transaction.mailFrom
        const dmsg = `sender ${sender.format()}`
        this.lognotice(dmsg, {
            code: constants.translate(retval),
            msg: msg || '',
        })

        const storeResults = (action) => {
            let addr = sender.format()
            if (addr.length > 2) {
                // all but null sender
                addr = addr.slice(1, -1) // trim off < >
            }
            this.transaction.results.add(
                { name: 'mail_from' },
                {
                    action,
                    code: constants.translate(retval),
                    address: addr,
                },
            )
        }

        switch (retval) {
            case constants.deny:
                this.respond(550, msg || `${dmsg} denied`, () => {
                    storeResults('reject')
                    this.resetTransaction()
                })
                break
            case constants.denydisconnect:
                this.respond(550, msg || `${dmsg} denied`, () => {
                    storeResults('reject')
                    this.disconnect()
                })
                break
            case constants.denysoft:
                this.respond(450, msg || `${dmsg} denied`, () => {
                    storeResults('tempfail')
                    this.resetTransaction()
                })
                break
            case constants.denysoftdisconnect:
                this.respond(450, msg || `${dmsg} denied`, () => {
                    storeResults('tempfail')
                    this.disconnect()
                })
                break
            default:
                storeResults('accept')
                this.respond(250, msg || `${dmsg} OK`)
        }
    }
    rcptIncr(rcpt, action, msg, retval) {
        this.transaction.rcptCount[action]++
        this.rcptCount[action]++

        const addr = rcpt.format()
        const recipient = {
            address: addr.slice(1, -1),
            action,
        }

        if (msg && action !== 'accept') {
            if (typeof msg === 'object' && msg.constructor.name === 'DSN') {
                recipient.msg = msg.reply
                recipient.code = msg.code
            } else {
                recipient.msg = msg
                recipient.code = constants.translate(retval)
            }
        }

        this.transaction.results.push({ name: 'rcpt_to' }, { recipient })
    }
    rcptOkRespond(retval, msg) {
        if (!this.transaction) {
            this.results.add(this, {
                err: 'rcpt_ok_respond found no transaction',
            })
            return
        }
        if (!msg) msg = this.lastRcptMsg
        const rcpt = this.transaction.rcptTo[this.transaction.rcptTo.length - 1]
        const dmsg = `recipient ${rcpt.format()}`
        // Log OK instead of CONT as this hook only runs if hook_rcpt returns OK
        this.lognotice(dmsg, {
            code: constants.translate(retval === constants.cont ? constants.ok : retval),
            msg: msg || '',
            sender: this.transaction.mailFrom.address,
        })
        switch (retval) {
            case constants.deny:
                this.respond(550, msg || `${dmsg} denied`, () => {
                    this.rcptIncr(rcpt, 'reject', msg, retval)
                    this.transaction.rcptTo.pop()
                })
                break
            case constants.denydisconnect:
                this.respond(550, msg || `${dmsg} denied`, () => {
                    this.rcptIncr(rcpt, 'reject', msg, retval)
                    this.disconnect()
                })
                break
            case constants.denysoft:
                this.respond(450, msg || `${dmsg} denied`, () => {
                    this.rcptIncr(rcpt, 'tempfail', msg, retval)
                    this.transaction.rcptTo.pop()
                })
                break
            case constants.denysoftdisconnect:
                this.respond(450, msg || `${dmsg} denied`, () => {
                    this.rcptIncr(rcpt, 'tempfail', msg, retval)
                    this.disconnect()
                })
                break
            default:
                this.respond(250, msg || `${dmsg} OK`, () => {
                    this.rcptIncr(rcpt, 'accept', msg, retval)
                })
        }
    }
    rcptRespond(retval, msg) {
        if (retval === constants.cont && this.relaying) {
            retval = constants.ok
        }

        if (!this.transaction) {
            this.results.add(this, {
                err: 'rcpt_respond found no transaction',
            })
            return
        }
        const rcpt = this.transaction.rcptTo[this.transaction.rcptTo.length - 1]
        const dmsg = `recipient ${rcpt.format()}`
        if (retval !== constants.ok) {
            this.lognotice(dmsg, {
                code: constants.translate(retval === constants.cont ? constants.ok : retval),
                msg: msg || '',
                sender: this.transaction.mailFrom.address,
            })
        }
        switch (retval) {
            case constants.deny:
                this.respond(550, msg || `${dmsg} denied`, () => {
                    this.rcptIncr(rcpt, 'reject', msg, retval)
                    this.transaction.rcptTo.pop()
                })
                break
            case constants.denydisconnect:
                this.respond(550, msg || `${dmsg} denied`, () => {
                    this.rcptIncr(rcpt, 'reject', msg, retval)
                    this.disconnect()
                })
                break
            case constants.denysoft:
                this.respond(450, msg || `${dmsg} denied`, () => {
                    this.rcptIncr(rcpt, 'tempfail', msg, retval)
                    this.transaction.rcptTo.pop()
                })
                break
            case constants.denysoftdisconnect:
                this.respond(450, msg || `${dmsg} denied`, () => {
                    this.rcptIncr(rcpt, 'tempfail', msg, retval)
                    this.disconnect()
                })
                break
            case constants.ok:
                // Store any msg for rcpt_ok
                this.lastRcptMsg = msg
                this.plugins.runHooks('rcpt_ok', this, rcpt)
                break
            default: {
                if (retval !== constants.cont) {
                    this.logalert('No plugin determined if relaying was allowed')
                }
                const rejMsg = `I cannot deliver mail for ${rcpt.format()}`
                this.respond(550, rejMsg, () => {
                    this.rcptIncr(rcpt, 'reject', rejMsg, retval)
                    this.transaction.rcptTo.pop()
                })
            }
        }
    }
    /////////////////////////////////////////////////////////////////////////////
    // HAProxy support

    applyProxy(proxy) {
        if (this.proxy.timer) {
            clearTimeout(this.proxy.timer)
            this.proxy.timer = null
        }

        const { proto, srcIp, srcPort, dstIp, dstPort } = proxy
        const proxyIp = proxy.proxyIp || this.remote.ip

        // Apply changes
        this.loginfo('HAProxy', {
            proto,
            srcIp: `${srcIp}:${srcPort}`,
            dstIp: `${dstIp}:${dstPort}`,
        })

        this.notes.proxy = {
            type: 'haproxy',
            proto,
            srcIp,
            srcPort,
            dstIp,
            dstPort,
            proxyIp,
        }

        this.resetTransaction(() => {
            this.set('proxy.ip', proxyIp)
            this.set('proxy.type', 'haproxy')
            this.relaying = false
            this.set('local.ip', dstIp)
            this.set('local.port', parseInt(dstPort, 10))
            this.set('remote.ip', srcIp)
            this.set('remote.port', parseInt(srcPort, 10))
            this.set('remote.host', null)
            this.set('hello.host', null)
            this.results.add({ name: 'local' }, this.local)
            this.results.add({ name: 'remote' }, this.remote)
            this.plugins.runHooks('connect_init', this)
        })
    }

    cmdProxy(line) {
        if (!this.proxy.allowed) {
            this.respond(421, `PROXY not allowed from ${this.remote.ip}`)
            return this.disconnect()
        }

        const proxy = netUtils.parseProxyLine(line)
        if (!proxy) {
            this.respond(421, 'Invalid PROXY format')
            return this.disconnect()
        }

        this.applyProxy(proxy)
    }
    /////////////////////////////////////////////////////////////////////////////
    // SMTP Commands

    cmdInternalcmd(line) {
        if (!this.remote.isLocal) {
            return this.respond(501, 'INTERNALCMD not allowed remotely')
        }
        const results = String(line).split(/ +/)
        if (/key:/.test(results[0])) {
            const internalKey = this.config.get('internalcmd_key')
            if (results[0] != `key:${internalKey}`) {
                return this.respond(501, 'Invalid internalcmd_key - check config')
            }
            results.shift()
        } else if (this.config.get('internalcmd_key')) {
            return this.respond(501, 'Missing internalcmd_key - check config')
        }

        // Now send the internal command to the master process
        const command = results.shift()
        if (!command) {
            return this.respond(501, 'No command given')
        }

        this.runtime.sendToMaster(command, results)
        return this.respond(250, 'Command sent for execution. Check Haraka logs for results.')
    }
    cmdHelo(line) {
        const results = String(line).split(/ +/)
        const host = results[0]
        if (!host) {
            return this.respond(501, 'HELO requires domain/address - see RFC-2821 4.1.1.1')
        }
        // RFC 5321 §4.1.1.1: the domain/address-literal cannot contain
        // control characters. process_line() only strips the first \r?\n,
        // so a bare \r could otherwise survive into hello.host and the
        // generated Received: header / logs (header injection).
        if (/[\x00-\x1f\x7f]/.test(host)) {
            return this.respond(501, 'HELO syntax error - see RFC-2821 4.1.1.1')
        }

        this.resetTransaction(() => {
            this.set('hello', 'verb', 'HELO')
            this.set('hello', 'host', host)
            this.results.add({ name: 'helo' }, this.hello)
            this.plugins.runHooks('helo', this, host)
        })
    }
    cmdEhlo(line) {
        const results = String(line).split(/ +/)
        const host = results[0]
        if (!host) {
            return this.respond(501, 'EHLO requires domain/address - see RFC-2821 4.1.1.1')
        }
        // RFC 5321 §4.1.1.1: reject control chars (see cmd_helo).
        if (/[\x00-\x1f\x7f]/.test(host)) {
            return this.respond(501, 'EHLO syntax error - see RFC-2821 4.1.1.1')
        }

        this.resetTransaction(() => {
            this.set('hello', 'verb', 'EHLO')
            this.set('hello', 'host', host)
            this.results.add({ name: 'helo' }, this.hello)
            this.plugins.runHooks('ehlo', this, host)
        })
    }
    cmdQuit(args) {
        // RFC 5321 Section 4.3.2
        // QUIT does not accept arguments
        if (args) {
            return this.respond(501, 'Syntax error')
        }
        this.plugins.runHooks('quit', this)
    }
    cmdRset(args) {
        // RFC 5321 Section 4.3.2
        // RSET does not accept arguments
        if (args) {
            return this.respond(501, 'Syntax error')
        }
        this.plugins.runHooks('rset', this)
    }
    cmdVrfy() {
        // only supported via plugins
        this.plugins.runHooks('vrfy', this)
    }
    cmdNoop() {
        this.plugins.runHooks('noop', this)
    }
    cmdHelp() {
        this.respond(250, 'Not implemented')
    }
    cmdMail(line) {
        if (!this.hello.host) {
            this.errors++
            return this.respond(503, 'Use EHLO/HELO before MAIL')
        }
        // Require authentication on ports 587 & 465
        if (!this.relaying && [587, 465].includes(this.local.port)) {
            this.errors++
            return this.respond(550, 'Authentication required')
        }

        let results
        try {
            results = rfc1869.parse('mail', line, !this.relaying && this.cfg.main.strictRfc1869)
        } catch (err) {
            this.errors++
            if (err.stack) {
                this.lognotice(err.stack.split(/\n/)[0])
            } else {
                this.logerror(err)
            }
            // Explicitly handle out-of-disk space errors
            if (err.code === 'ENOSPC') {
                return this.respond(452, 'Internal Server Error')
            } else {
                return this.respond(501, ['Command parsing failed', err])
            }
        }

        let from
        const fromRaw = results.shift()
        try {
            from = new Address(fromRaw, { postel: this.cfg.main.postel })
        } catch (err) {
            const msg = `Invalid MAIL FROM address ${utils.sanitize(fromRaw)}: ${err.message}`
            this.lognotice(msg)
            return this.respond(501, msg)
        }

        // Get rest of key=value pairs
        const params = {}
        for (const param of results) {
            const kv = param.match(/^([^=]+)(?:=(.+))?$/)
            if (kv) params[kv[1].toUpperCase()] = kv[2] || null
        }

        // Parameters are only valid if EHLO was sent
        if (!this.esmtp && Object.keys(params).length > 0) {
            return this.respond(555, 'Invalid command parameters')
        }

        // Handle SIZE extension
        if (params?.SIZE && params.SIZE > 0) {
            if (this.cfg.max.bytes > 0 && params.SIZE > this.cfg.max.bytes) {
                return this.respond(550, 'Message too big!')
            }
        }

        this.initTransaction(() => {
            this.transaction.mailFrom = from
            if (this.hello.verb == 'HELO') {
                this.transaction.encoding = 'binary'
                this.encoding = 'binary'
            }
            this.plugins.runHooks('mail', this, [from, params])
        })
    }
    cmdRcpt(line) {
        if (!this.transaction || !this.transaction.mailFrom) {
            this.errors++
            return this.respond(503, 'Use MAIL before RCPT')
        }

        let results
        try {
            results = rfc1869.parse('rcpt', line, this.cfg.main.strictRfc1869 && !this.relaying)
        } catch (err) {
            this.errors++
            if (err.stack) {
                this.lognotice(err.stack.split(/\n/)[0])
            } else {
                this.logerror(err)
            }
            // Explicitly handle out-of-disk space errors
            if (err.code === 'ENOSPC') {
                return this.respond(452, 'Internal Server Error')
            } else {
                return this.respond(501, ['Command parsing failed', err])
            }
        }

        let recip
        const recipRaw = results.shift()
        try {
            recip = new Address(recipRaw, { postel: this.cfg.main.postel })
        } catch (err) {
            const msg = `Invalid RCPT TO address ${utils.sanitize(recipRaw)}: ${err.message}`
            this.lognotice(msg)
            return this.respond(501, msg)
        }

        // Get rest of key=value pairs
        const params = {}
        for (const param of results) {
            const kv = param.match(/^([^=]+)(?:=(.+))?$/)
            if (kv) params[kv[1].toUpperCase()] = kv[2] || null
        }

        // Parameters are only valid if EHLO was sent
        if (!this.esmtp && Object.keys(params).length > 0) {
            return this.respond(555, 'Invalid command parameters')
        }

        this.transaction.rcptTo.push(recip)
            this.plugins.runHooks('rcpt', this, [recip, params])
    }
    receivedLine() {
        let smtp = this.hello.verb === 'EHLO' ? 'ESMTP' : 'SMTP'
        // Implement RFC3848
        if (this.tls.enabled) smtp += 'S'
        if (this.authheader) smtp += 'A'

        let sslheader

        if (this.get('tls.cipher.version')) {
            // standardName appeared in Node.js v12.16 and v13.4
            // RFC 8314
            sslheader = `tls ${this.tls.cipher.standardName || this.tls.cipher.name}`
        }

        let receivedHeader = `from ${this.hello.host} (${this.getRemote('info')})\r
\tby ${this.local.host} (${this.local.info}) with ${smtp} id ${this.transaction.uuid}\r
\tenvelope-from ${this.transaction.mailFrom.format()}`

        if (sslheader) receivedHeader += `\r\n\t${sslheader.replace(/\r?\n\t?$/, '')}`

        // Does not follow RFC 5321 section 4.4 grammar
        if (this.authheader) receivedHeader += ` ${this.authheader.replace(/\r?\n\t?$/, '')}`

        receivedHeader += `;\r\n\t${utils.dateToStr(new Date())}`

        return receivedHeader
    }
    authResults(message) {
        // https://datatracker.ietf.org/doc/rfc7001/
        const hasTran = !!this.transaction?.notes

        // initialize connection note
        if (!this.notes.authenticationResults) {
            this.notes.authenticationResults = []
        }

        // initialize transaction note, if possible
        if (hasTran === true && !this.transaction.notes.authenticationResults) {
            this.transaction.notes.authenticationResults = []
        }

        // Strip CR/LF and other control chars: an attacker-influenced
        // value (e.g. a failed AUTH username, see auth_base) must not be
        // able to inject extra header lines into Authentication-Results.
        // The legitimate folding (;\r\n\t) is added by the join below.
        // if message, store it in the appropriate note
        if (message) {
            if (hasTran === true) {
                this.transaction.notes.authenticationResults.push(utils.sanitize(message))
            } else {
                this.notes.authenticationResults.push(utils.sanitize(message))
            }
        }

        // assemble the new header
        let header = [utils.sanitize(this.local.host), ...this.notes.authenticationResults]
        if (hasTran === true) {
            header = [...header, ...this.transaction.notes.authenticationResults]
        }
        if (header.length === 1) return '' // no results
        return header.join(';\r\n\t')
    }
    authResultsClean() {
        // move any existing Auth-Res headers to Original-Auth-Res headers
        // http://tools.ietf.org/html/draft-kucherawy-original-authres-00.html
        const ars = this.transaction.header.getAll('Authentication-Results')
        if (ars.length === 0) return

        for (const element of ars) {
            this.transaction.addHeader('Original-Authentication-Results', element)
        }
        this.transaction.removeHeader('Authentication-Results')
        this.logdebug('Authentication-Results moved to Original-Authentication-Results')
    }
    cmdData(args) {
        // RFC 5321 Section 4.3.2
        // DATA does not accept arguments
        if (args) {
            this.errors++
            return this.respond(501, 'Syntax error')
        }
        if (!this.transaction) {
            this.errors++
            return this.respond(503, 'MAIL required first')
        }
        if (!this.transaction.rcptTo.length) {
            if (this.pipelining) {
                return this.respond(554, 'No valid recipients')
            }
            this.errors++
            return this.respond(503, 'RCPT required first')
        }

        if (this.cfg.headers.addReceived) {
            this.accumulateData(`Received: ${this.receivedLine()}\r\n`)
        }
        this.plugins.runHooks('data', this)
    }
    dataRespond(retval, msg) {
        let cont = 0
        switch (retval) {
            case constants.deny:
                this.respond(554, msg || 'Message denied', () => {
                    this.resetTransaction()
                })
                break
            case constants.denydisconnect:
                this.respond(554, msg || 'Message denied', () => {
                    this.disconnect()
                })
                break
            case constants.denysoft:
                this.respond(451, msg || 'Message denied', () => {
                    this.resetTransaction()
                })
                break
            case constants.denysoftdisconnect:
                this.respond(451, msg || 'Message denied', () => {
                    this.disconnect()
                })
                break
            default:
                cont = 1
        }
        if (!cont) return

        // We already checked for MAIL/RCPT in cmd_data
        this.respond(354, 'go ahead, make my day', () => {
            // OK... now we get the data
            this.state = states.DATA
            this.transaction.dataBytes = 0
        })
    }
    accumulateData(line) {
        this.transaction.dataBytes += line.length

        // Look for .\r\n
        if (line.length === 3 && line[0] === 0x2e && line[1] === 0x0d && line[2] === 0x0a) {
            this.dataDone()
            return
        }

        // Look for .\n
        if (line.length === 2 && line[0] === 0x2e && line[1] === 0x0a) {
            this.lognotice('Client sent bare line-feed - .\\n rather than .\\r\\n')
            this.respond(451, 'Bare line-feed; see http://haraka.github.io/barelf/', () => {
                this.resetTransaction()
            })
            return
        }

        // Stop accumulating data as we're going to reject at dot.
        if (this.cfg.max.bytes && this.transaction.dataBytes > this.cfg.max.bytes) {
            return
        }

        if (this.transaction.mimePartCount >= this.cfg.max.mimeParts) {
            this.logcrit('Possible DoS attempt - too many MIME parts')
            this.respond(554, 'Transaction failed due to too many MIME parts', () => {
                this.disconnect()
            })
            return
        }

        this.transaction.addData(line)
    }
    dataDone() {
        this.pause()
        this.totalbytes += this.transaction.dataBytes

        // Check message size limit
        if (this.cfg.max.bytes && this.transaction.dataBytes > this.cfg.max.bytes) {
            this.lognotice(`Incoming message exceeded max size of ${this.cfg.max.bytes}`)
            return this.plugins.runHooks('max_data_exceeded', this)
        }

        // Check max received headers count
        if (this.transaction.header.getAll('received').length > this.cfg.headers.maxReceived) {
            this.logerror('Incoming message had too many Received headers')
            this.respond(550, 'Too many received headers - possible mail loop', () => {
                this.resetTransaction()
            })
            return
        }

        // Warn if we hit the maximum parsed header lines limit
        if (this.transaction.headerLines.length >= this.cfg.headers.maxLines) {
            this.logwarn(`Incoming message reached maximum parsing limit of ${this.cfg.headers.maxLines} header lines`)
        }

        if (this.cfg.headers.cleanAuthResults) {
            this.authResultsClean() // rename old A-R headers
        }
        const arField = this.authResults() // assemble new one
        if (arField) {
            this.transaction.addHeader('Authentication-Results', arField)
        }

        this.transaction.endData(() => {
            // As this will be called asynchronously,
            // make sure we still have a transaction.
            if (!this.transaction) return
            // Record the start time of this hook as we can't take too long
            // as the client will typically hang up after 2 to 3 minutes
            // despite the RFC mandating that 10 minutes should be allowed.
            this.transaction.dataPostStart = Date.now()
            this.plugins.runHooks('data_post', this)
        })
    }
    dataPostRespond(retval, msg) {
        if (!this.transaction) return
        this.transaction.dataPostDelay = (Date.now() - this.transaction.dataPostStart) / 1000
        const mid = this.transaction.header.get('Message-ID') || ''
        this.lognotice('message', {
            mid: mid.replace(/\r?\n/, ''),
            size: this.transaction.dataBytes,
            rcpts: `${this.transaction.rcptCount.accept}/${this.transaction.rcptCount.tempfail}/${this.transaction.rcptCount.reject}`,
            delay: this.transaction.dataPostDelay,
            code: constants.translate(retval),
            msg: msg || '',
        })
        const arField = this.authResults() // assemble A-R header
        if (arField) {
            this.transaction.removeHeader('Authentication-Results')
            this.transaction.addLeadingHeader('Authentication-Results', arField)
        }
        switch (retval) {
            case constants.deny:
                this.respond(550, msg || 'Message denied', () => {
                    this.msgCount.reject++
                    this.transaction.msgStatus = 'rejected'
                    this.resetTransaction(() => this.resume())
                })
                break
            case constants.denydisconnect:
                this.respond(550, msg || 'Message denied', () => {
                    this.msgCount.reject++
                    this.transaction.msgStatus = 'rejected'
                    this.disconnect()
                })
                break
            case constants.denysoft:
                this.respond(450, msg || 'Message denied temporarily', () => {
                    this.msgCount.tempfail++
                    this.transaction.msgStatus = 'deferred'
                    this.resetTransaction(() => this.resume())
                })
                break
            case constants.denysoftdisconnect:
                this.respond(450, msg || 'Message denied temporarily', () => {
                    this.msgCount.tempfail++
                    this.transaction.msgStatus = 'deferred'
                    this.disconnect()
                })
                break
            default:
                if (this.relaying) {
                    this.plugins.runHooks('queue_outbound', this)
                } else {
                    this.plugins.runHooks('queue', this)
                }
        }
    }
    maxDataExceededRespond(retval) {
        // TODO: Maybe figure out what to do with other return codes
        this.respond(retval === constants.denysoft ? 450 : 550, 'Message too big!', () => {
            this.resetTransaction()
        })
    }
    queueMsg(retval, msg) {
        if (msg) {
            if (typeof msg === 'object' && msg.constructor.name === 'DSN') {
                return msg.reply
            }
            return msg
        }

        switch (retval) {
            case constants.ok:
                return 'Message Queued'
            case constants.deny:
            case constants.denydisconnect:
                return 'Message denied'
            case constants.denysoft:
            case constants.denysoftdisconnect:
                return 'Message denied temporarily'
            default:
                return ''
        }
    }
    storeQueueResult(retval, msg) {
        const resAs = { name: 'queue' }
        switch (retval) {
            case constants.ok:
                this.transaction.results.add(resAs, { pass: msg })
                break
            case constants.deny:
            case constants.denydisconnect:
                this.transaction.results.add(resAs, { fail: msg })
                break
            case constants.denysoft:
            case constants.denysoftdisconnect:
                this.transaction.results.add(resAs, { fail: msg, soft: true })
                break
            case constants.cont:
                break
            default:
                this.transaction.results.add(resAs, { msg })
                break
        }
    }
    queueOutboundRespond(retval, msg) {
        if (this.remote.closed) return
        msg = this.queueMsg(retval, msg) || 'Message Queued'
        this.storeQueueResult(retval, msg)
        msg = `${msg} (${this.transaction.uuid})`
        if (retval !== constants.ok) {
            this.lognotice('queue', {
                code: constants.translate(retval),
                msg,
            })
        }
        switch (retval) {
            case constants.ok:
                this.plugins.runHooks('queue_ok', this, msg)
                break
            case constants.deny:
                this.respond(550, msg, () => {
                    this.msgCount.reject++
                    this.transaction.msgStatus = 'rejected'
                    this.resetTransaction(() => this.resume())
                })
                break
            case constants.denydisconnect:
                this.respond(550, msg, () => {
                    this.msgCount.reject++
                    this.transaction.msgStatus = 'rejected'
                    this.disconnect()
                })
                break
            case constants.denysoft:
                this.respond(450, msg, () => {
                    this.msgCount.tempfail++
                    this.transaction.msgStatus = 'deferred'
                    this.resetTransaction(() => this.resume())
                })
                break
            case constants.denysoftdisconnect:
                this.respond(450, msg, () => {
                    this.msgCount.tempfail++
                    this.transaction.msgStatus = 'deferred'
                    this.disconnect()
                })
                break
            default:
                this.outbound.sendTransEmail(this.transaction, (retval2, msg2) => {
                    if (!msg2) msg2 = this.queueMsg(retval2, msg)
                    switch (retval2) {
                        case constants.ok:
                            if (!msg2) msg2 = this.queueMsg(retval2, msg2)
                            this.plugins.runHooks('queue_ok', this, msg2)
                            break
                        case constants.deny:
                            if (!msg2) msg2 = this.queueMsg(retval2, msg2)
                            this.respond(550, msg2, () => {
                                this.msgCount.reject++
                                this.transaction.msgStatus = 'rejected'
                                this.resetTransaction(() => {
                                    this.resume()
                                })
                            })
                            break
                        default:
                            this.logerror(`Unrecognized response from outbound layer: ${retval2} : ${msg2}`)
                            this.respond(550, msg2 || 'Internal Server Error', () => {
                                this.msgCount.reject++
                                this.transaction.msgStatus = 'rejected'
                                this.resetTransaction(() => {
                                    this.resume()
                                })
                            })
                    }
                })
        }
    }
    queueRespond(retval, msg) {
        msg = this.queueMsg(retval, msg)
        this.storeQueueResult(retval, msg)
        msg = `${msg} (${this.transaction.uuid})`

        if (retval !== constants.ok) {
            this.lognotice('queue', {
                code: constants.translate(retval),
                msg,
            })
        }
        switch (retval) {
            case constants.ok:
                this.plugins.runHooks('queue_ok', this, msg)
                break
            case constants.deny:
                this.respond(550, msg, () => {
                    this.msgCount.reject++
                    this.transaction.msgStatus = 'rejected'
                    this.resetTransaction(() => this.resume())
                })
                break
            case constants.denydisconnect:
                this.respond(550, msg, () => {
                    this.msgCount.reject++
                    this.transaction.msgStatus = 'rejected'
                    this.disconnect()
                })
                break
            case constants.denysoft:
                this.respond(450, msg, () => {
                    this.msgCount.tempfail++
                    this.transaction.msgStatus = 'deferred'
                    this.resetTransaction(() => this.resume())
                })
                break
            case constants.denysoftdisconnect:
                this.respond(450, msg, () => {
                    this.msgCount.tempfail++
                    this.transaction.msgStatus = 'deferred'
                    this.disconnect()
                })
                break
            default:
                if (!msg) msg = 'Queuing declined or disabled, try later'
                this.respond(451, msg, () => {
                    this.msgCount.tempfail++
                    this.transaction.msgStatus = 'deferred'
                    this.resetTransaction(() => this.resume())
                })
                break
        }
    }
    queueOkRespond(retval, msg, params) {
        // This hook is common to both hook_queue and hook_queue_outbound
        // retval and msg are ignored in this hook so we always log OK
        this.lognotice('queue', {
            code: 'OK',
            msg: params || '',
        })

        this.respond(250, params, () => {
            this.msgCount.accept++
            if (this.transaction) this.transaction.msgStatus = 'accepted'
            this.resetTransaction(() => this.resume())
        })
    }
}

api.Connection = Connection

api.cfg = cfg

api.createConnection = (client, server, cfg) => {
    return new Connection(client, server, cfg)
}
api.setServer = (api) => {
    serverApi = api
}

logger.addLogMethods(Connection)

export default api
const exportedConnection = api.Connection
export { exportedConnection as Connection }
const exportedCfg = api.cfg
export { exportedCfg as cfg }
const exportedCreateconnection = api.createConnection
export { exportedCreateconnection as createConnection }
const exportedSetServer = api.setServer
export { exportedSetServer as setServer }
