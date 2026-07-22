import eventsModule from 'node:events'
import promisesModule from 'node:fs/promises'
import fsModule from 'node:fs'
import dnsModule from 'node:dns'
import netModule from 'node:net'
import pathModule from 'node:path'
import emailAddressmodule from '@tarakamail/core/address'
import configModule from '@tarakamail/config'
import constantsModule from '@tarakamail/core/constants'
import dsnModule from '@tarakamail/core/dsn'
import emailMessagemodule from '@tarakamail/core/message'
import netUtilsmodule from '@tarakamail/core/net'
import notesModule from '@tarakamail/core/notes'
import utilsModule from '@tarakamail/core/utils'
import loggerModule from '@tarakamail/core/logger'
import pluginsModule from '@tarakamail/core/plugins'
import clientPoolmodule from './client-pool'
import qfileModule from './qfile'
import tlsModule from './tls'
import configModule2 from './config'


const events = eventsModule
const fs = promisesModule
const { createReadStream } = fsModule
const dns = dnsModule
const net = netModule
const path = pathModule

const { Address } = emailAddressmodule
const config = configModule
const constants = constantsModule
const DSN = dsnModule
const message = emailMessagemodule
const netUtils = netUtilsmodule
const Notes = notesModule
const utils = utilsModule

const logger = loggerModule
const plugins = pluginsModule

const clientPool = clientPoolmodule
const _qfile = qfileModule
let outbound
const obtls = tlsModule

const FsyncWriteStream = utils.FsyncWriteStream

let defaultQueue

const obc = configModule2

/////////////////////////////////////////////////////////////////////////////
// HMailItem - encapsulates an individual outbound mail item

function dummyFunc() {}

class HMailItem extends events.EventEmitter {
    constructor(filename, filePath, notes, queue = defaultQueue, outboundRuntime = outbound) {
        super()

        const parts = _qfile.parts(filename)
        if (!parts) throw new Error(`Bad filename: ${filename}`)

        this.cfg = obc.cfg
        this.obtls = obtls
        this.name = 'outbound'
        this.path = filePath
        this.filename = filename
        this.nextProcess = parts.nextAttempt
        this.numFailures = parts.attempts
        this.pid = parts.pid
        this.notes = notes || new Notes()
        this.queue = queue
        this.outbound = outboundRuntime
        this.refcount = 1
        this.todo = null
        this.fileSize = 0
        this.nextCb = dummyFunc
        this.bounceError = null
        this.hook = null
        this.sizeFile()
    }

    dataStream() {
        return createReadStream(this.path, {
            start: this.dataStart,
            end: this.fileSize,
        })
    }

    async sizeFile() {
        try {
            const stats = await fs.stat(this.path)
            if (stats.size === 0) {
                this.logerror(`Error reading queue file ${this.filename}: zero bytes`)
                this.emit('error', `Error reading queue file ${this.filename}: zero bytes`)
                return
            }

            this.fileSize = stats.size
            this.readTodo()
        } catch (err) {
            // The file is unreadable (deleted, permissions, I/O error) and this.todo
            // is still null, so there is no sender to bounce to. Release the queue slot.
            this.logerror(`Error obtaining file size: ${err}`)
            this.nextCb()
        }
    }

    async readTodo() {
        try {
            const bytes = await this._streamBytesFrom(this.path, { start: 0, end: 3 })

            const todoLen = bytes.readUInt32BE(0)
            this.logdebug(`todo header length: ${todoLen}`)
            this.dataStart = todoLen + 4

            const todoBytes = await this._streamBytesFrom(this.path, { start: 4, end: todoLen + 3 })
            if (todoBytes.length !== todoLen) {
                const wrongLength = `Didn't find right amount of data in todo: ${this.path}`
                this.logcrit(wrongLength)
                try {
                    await fs.rename(this.path, path.join(this.queue.queueDir, `error.${this.filename}`))
                } catch (renameErr) {
                    this.logerror(`Failed to move corrupt todo file ${this.path} to error queue: ${renameErr}`)
                }
                this.emit('error', wrongLength) // Note nothing picks this up yet
                return
            }

            // we read everything
            const todoJson = todoBytes.toString().trim()
            const lastChar = todoJson.charAt(todoJson.length - 1)
            if (lastChar !== '}') {
                this.emit('error', `invalid todo header end char: ${lastChar} at pos ${todoLen} of ${this.filename}`)
                return
            }
            this.todo = JSON.parse(todoJson)
            // Queue files are durable data. Accept files created before the
            // camelCase migration while exposing only camelCase properties to
            // the delivery pipeline.
            this.todo.mailFrom ??= this.todo['mail_from']
            this.todo.rcptTo ??= this.todo['rcpt_to']
            this.todo.mailFrom = new Address(this.todo.mailFrom)
            this.todo.rcptTo = this.todo.rcptTo.map((a) => new Address(a))
            this.todo.notes = new Notes(this.todo.notes)
            this.emit('ready')
        } catch (err) {
            const errMsg = `Error reading queue file ${this.filename}: ${err}`
            this.logerror(errMsg)
            this.tempFail(errMsg)
        }
    }

    _streamBytesFrom(filePath, opts) {
        return new Promise((resolve, reject) => {
            if (opts.encoding !== undefined) {
                // passing an encoding to fs.createReadStream will change the type of data returned
                // ex: instead of returning a buffer, it may return a String, which will cause
                // Buffer.concat to barf. There's a reason this function has 'bytes' in the name
                reject(new Error('Thar be dragons here! Encode/decode on the result of this function'))
                return
            }
            const stream = createReadStream(filePath, opts)
            stream.on('error', reject)

            let rawBytes = Buffer.alloc(0)
            stream.on('data', (data) => {
                rawBytes = Buffer.concat([rawBytes, data])
            })

            stream.on('end', () => {
                resolve(rawBytes)
            })
        })
    }

    send() {
        if (obc.cfg.disabled) {
            // try again in 1 second if delivery is disabled
            this.logdebug('delivery disabled temporarily. Retrying in 1s.')
            setTimeout(() => {
                this.send()
            }, 1000)
            return
        }

        if (!this.todo) {
            this.once('ready', () => {
                this._send()
            })
        } else {
            this._send()
        }
    }

    _send() {
        plugins.runHooks('send_email', this)
    }

    sendEmailRespond(retval, delaySeconds) {
        if (retval === constants.delay) {
            // Try again in 'delay' seconds.
            this.logdebug(`Delivery of this email delayed for ${delaySeconds} seconds`)
            this.nextCb()
            this.queue.tempFailQueue.add(this.filename, delaySeconds * 1000, () => {
                this.queue.deliveryQueue.push(this)
            })
        } else {
            this.logdebug(`Sending mail: ${this.filename}`)
            this.getMx()
        }
    }

    getMx() {
        const { domain } = this.todo
        plugins.runHooks('get_mx', this, domain)
    }

    async getMxRespond(retval, mx) {
        switch (retval) {
            case constants.ok: {
                this.logdebug(`MX from Plugin: ${this.todo.domain} => 0 ${JSON.stringify(mx)}`)
                let mxList
                if (Array.isArray(mx)) {
                    mxList = mx.map((m) => new netUtils.HarakaMx(m))
                } else {
                    mxList = [new netUtils.HarakaMx(mx)]
                }
                return this.foundMx(mxList)
            }
            case constants.deny:
                this.logwarn(`get_mx plugin returned DENY: ${mx}`)
                for (const rcpt of this.todo.rcptTo) {
                    this.extendRcptWithDsn(rcpt, DSN.addrBadDestSystem(`No MX for ${this.todo.domain}`))
                }
                return this.bounce(`No MX for ${this.todo.domain}`)
            case constants.denysoft:
                this.logwarn(`get_mx plugin returned DENYSOFT: ${mx}`)
                for (const rcpt of this.todo.rcptTo) {
                    this.extendRcptWithDsn(
                        rcpt,
                        DSN.addrBadDestSystem(`Temporary MX lookup error for ${this.todo.domain}`, 450),
                    )
                }
                return this.tempFail(`Temporary MX lookup error for ${this.todo.domain}`)
        }

        // none of the above return codes, drop through to DNS
        try {
            const exchanges = await netUtils.getMx(this.todo.domain)

            if (exchanges.length) {
                this.foundMx(this.sortMx(exchanges))
            } else {
                for (const rcpt of this.todo.rcptTo) {
                    this.extendRcptWithDsn(
                        rcpt,
                        DSN.addrBadDestSystem(`Nowhere to deliver mail to for domain: ${this.todo.domain}`),
                    )
                }
                this.bounce(`Nowhere to deliver mail to for domain: ${this.todo.domain}`)
            }
        } catch (e) {
            this.getMxError(e)
        }
    }

    getMxError(err) {
        this.lognotice(`MX Lookup for ${this.todo.domain} failed: ${err}`)

        if (err.code === dns.NXDOMAIN || err.code === dns.NOTFOUND) {
            for (const rcpt of this.todo.rcptTo) {
                this.extendRcptWithDsn(rcpt, DSN.addrBadDestSystem(`No Such Domain: ${this.todo.domain}`))
            }
            this.bounce(`No Such Domain: ${this.todo.domain}`)
        } else {
            // every other error is transient
            for (const rcpt of this.todo.rcptTo) {
                this.extendRcptWithDsn(rcpt, DSN.addrUnspecified(`DNS lookup failure: ${this.todo.domain}`))
            }
            this.tempFail(`DNS lookup failure: ${err}`)
        }
    }

    async foundMx(mxs) {
        // support RFC 7505 null MX
        if (mxs.length === 1 && mxs[0].priority === 0 && mxs[0].exchange === '') {
            for (const rcpt of this.todo.rcptTo) {
                this.extendRcptWithDsn(
                    rcpt,
                    DSN.addrNullMx(`Domain ${this.todo.domain} sends and receives no email (NULL MX)`),
                )
            }
            return this.bounce(`Domain ${this.todo.domain} sends and receives no email (NULL MX)`)
        }

        // resolves the MX hostnames to IPs
        this.mxlist = await netUtils.resolveMxHosts(mxs)

        switch (obc.cfg.inetPrefer) {
            case 'v4':
                this.mxlist = [
                    ...this.mxlist.filter((mx) => !net.isIP(mx.exchange) || net.isIPv4(mx.exchange)),
                    ...this.mxlist.filter((mx) => net.isIPv6(mx.exchange)),
                ]
                break
            case 'v6':
                this.mxlist = [
                    ...this.mxlist.filter((mx) => !net.isIP(mx.exchange) || net.isIPv6(mx.exchange)),
                    ...this.mxlist.filter((mx) => net.isIPv4(mx.exchange)),
                ]
                break
        }

        this.tryDeliver()
    }

    async tryDeliver() {
        // are any MXs left?
        if (this.mxlist.length === 0) {
            for (const rcpt of this.todo.rcptTo) {
                this.extendRcptWithDsn(rcpt, DSN.addrBadDestSystem(`Tried all MXs ${this.todo.domain}`))
            }
            return this.tempFail('Tried all MXs')
        }

        const mx = this.mxlist.shift()

        if (!obc.cfg.localMxOk && mx.fromDns && (await netUtils.isLocalHost(mx.exchange))) {
            this.loginfo(`MX ${mx.exchange} is local, skipping since local_mx_ok=false`)
            return this.tryDeliver() // try next MX
        }

        this.forceTls = this.getForceTls(mx)

        if (this.todo.notes.outboundIp) {
            this.logerror(`notes.outbound_ip is deprecated. Use get_mx.bind instead!`)
            if (!mx.bind) mx.bind = this.todo.notes.outboundIp
        }

        // Allow transaction notes to set outbound IP helo
        if (this.todo.notes.outboundHelo) {
            mx.bindHelo = this.todo.notes.outboundHelo
        }

        const host = mx.path ? mx.path : mx.exchange
        const lmtp = mx.usingLmtp ? ' using LMTP' : ''
        if (!mx.port) mx.port = mx.usingLmtp ? 24 : 25
        const fromDns = mx.fromDns ? ' (via DNS)' : ''

        this.logdebug(
            `deliver: ${mx.bindHelo} -> ${host}${lmtp}${fromDns} (${this.queue.deliveryQueue.length()}) (${this.queue.tempFailQueue.length()})`,
        )
        clientPool.getClient(mx, (err, socket) => {
            if (err) {
                if (/connection timed out|connect ECONNREFUSED/.test(err)) {
                    logger.notice(this, `Failed to get socket: ${err}`)
                } else {
                    logger.error(this, `Failed to get socket: ${err}`)
                }

                return this.tryDeliver() // try next MX
            }
            this.tryDeliverHostOnSocket(mx, host, mx.port, socket)
        })
    }

    tryDeliverHostOnSocket(mx, host, port, socket) {
        const self = this
        let processingMail = true
        let command = mx.usingLmtp ? 'connect_lmtp' : 'connect'

        for (const l of ['error', 'timeout', 'close', 'end']) {
            socket.removeAllListeners(l)
        }

        socket.once('timeout', function () {
            socket.emit('error', `socket timeout waiting on ${command}`)
        })

        socket.on('error', (err) => {
            if (!processingMail) return

            self.logerror(`Ongoing connection failed to ${host}:${port} : ${err}`)
            processingMail = false
            clientPool.releaseClient(socket, mx)
            if (err.source === 'tls') {
                // Let optional Haraka plugins observe the failure. A plugin
                // may persist a policy decision, but never owns delivery.
                return plugins.runHooks('outbound_tls_failed', self, {
                    host,
                    domain: self.todo.domain,
                    port,
                    mx,
                    error: err,
                    resume: () => self.tryDeliver(),
                })
            }
            self.tryDeliver() // try the next MX
        })

        socket.once('close', () => {
            if (!processingMail) return

            self.logerror(`Remote end ${host}:${port} closed connection while we were processing mail. Trying next MX.`)
            processingMail = false
            clientPool.releaseClient(socket, mx)
            self.tryDeliver()
        })

        socket.once('end', () => {
            socket.writable = false
            if (!processingMail) clientPool.releaseClient(socket, mx)
        })

        let response = []

        let recipIndex = 0
        const recipients = this.todo.rcptTo
        let lmtpRcptIdx = 0

        let lastRecip = null
        const okRecips = []
        const failRecips = []
        const bounceRecips = []
        let secured = false
        let authenticating = false
        let authenticated = false
        let smtpProperties = {
            tls: false,
            maxSize: 0,
            eightbitmime: false,
            enhStatusCodes: false,
            auth: [],
        }

        const sendCommand = (socket.sendCommand = (cmd, data) => {
            if (!socket.writable) {
                self.logerror('Socket writability went away')
                if (processingMail) {
                    processingMail = false
                    clientPool.releaseClient(socket, mx)
                    return self.tryDeliver()
                }
                return
            }
            if (self.forceTls && !['EHLO', 'LHLO', 'STARTTLS'].includes(cmd.toUpperCase()) && !socket.isSecure()) {
                // For safety against programming mistakes
                self.logerror(
                    'Blocking attempt to send unencrypted data to forced TLS socket. This message indicates a programming error in the software.',
                )
                processingMail = false
                clientPool.releaseClient(socket, mx)
                return
            }

            let line = `${cmd}${data ? ` ${data}` : ''}`
            if (cmd === 'dot' || cmd === 'dot_lmtp') {
                line = '.'
            }
            if (authenticating) cmd = 'auth'
            self.logprotocol(`C: ${line}`)
            socket.write(`${line}\r\n`, 'utf8', (err) => {
                if (err) {
                    self.logcrit(`Socket write failed unexpectedly: ${err}`)
                    // We may want to release client here - but I want to get this
                    // line of code in before we do that so we might see some logging
                    // in case of errors.
                    // client-pool.release_client(socket, mx);
                }
            })
            command = cmd.toLowerCase()
            response = []
        })

        function setEhloProps() {
            for (let i = 0, l = response.length; i < l; i++) {
                const r = response[i]
                if (r.toUpperCase() === '8BITMIME') {
                    smtpProperties.eightbitmime = true
                } else if (r.toUpperCase() === 'STARTTLS') {
                    smtpProperties.tls = true
                } else if (r.toUpperCase() === 'ENHANCEDSTATUSCODES') {
                    smtpProperties.enhStatusCodes = true
                } else if (r.toUpperCase() === 'SMTPUTF8') {
                    smtpProperties.smtputf8 = true
                } else {
                    // Check for SIZE parameter and limit
                    let matches = r.match(/^SIZE\s+(\d+)$/)
                    if (matches) {
                        smtpProperties.maxSize = matches[1]
                    }
                    // Check for AUTH
                    matches = r.match(/^AUTH\s+(.+)$/)
                    if (matches) {
                        smtpProperties.auth = matches[1].split(/\s+/)
                    }
                }
            }
        }

        function getReversePathWithParams() {
            const rp = self.todo.mailFrom.format(!smtpProperties.smtputf8)
            let rpParams = ''
            if (smtpProperties.smtputf8 && hasNonAscii(rp)) rpParams += ' SMTPUTF8'
            return `FROM:${rp}${rpParams}`
        }

        function hasNonAscii(string) {
            return [...string].some((char) => char.charCodeAt(0) > 127)
        }

        function authAndMailPhase() {
            if (!authenticated && mx.authUser && mx.authPass) {
                // We have AUTH credentials to send for this domain

                if (!(Array.isArray(smtpProperties.auth) && smtpProperties.auth.length)) {
                    // AUTH not offered
                    self.logwarn(
                        `AUTH configured for domain ${self.todo.domain} but host ${host} did not advertise AUTH capability`,
                    )
                    // Try and send the message without authentication
                    return sendCommand('MAIL', getReversePathWithParams())
                }

                if (!mx.authType) {
                    // User hasn't specified an authentication type, so we pick one
                    // We'll prefer CRAM-MD5 as it's the most secure that we support.
                    if (smtpProperties.auth.includes('CRAM-MD5')) {
                        mx.authType = 'CRAM-MD5'
                    }
                    // PLAIN requires less round-trips compared to LOGIN
                    else if (smtpProperties.auth.includes('PLAIN')) {
                        // PLAIN requires less round trips compared to LOGIN
                        // So we'll make this our 2nd pick.
                        mx.authType = 'PLAIN'
                    } else if (smtpProperties.auth.includes('LOGIN')) {
                        mx.authType = 'LOGIN'
                    }
                }

                if (!mx.authType || (mx.authType && !smtpProperties.auth.includes(mx.authType.toUpperCase()))) {
                    // No compatible authentication types offered by the server
                    self.logwarn(
                        `AUTH configured for domain ${self.todo.domain} but host ${host}did not offer any compatible types${mx.authType ? ` (requested: ${mx.authType})` : ''} (offered: ${smtpProperties.auth.join(',')})`,
                    )
                    // Proceed without authentication
                    return sendCommand('MAIL', getReversePathWithParams())
                }

                switch (mx.authType.toUpperCase()) {
                    case 'PLAIN':
                        return sendCommand('AUTH', `PLAIN ${utils.base64(`\0${mx.authUser}\0${mx.authPass}`)}`)
                    case 'LOGIN':
                        authenticating = true
                        return sendCommand('AUTH', 'LOGIN')
                    case 'CRAM-MD5':
                        authenticating = true
                        return sendCommand('AUTH', 'CRAM-MD5')
                    default:
                        // Unsupported AUTH type
                        self.logwarn(
                            `Unsupported authentication type ${mx.authType.toUpperCase()} requested for domain ${self.todo.domain}`,
                        )
                        return sendCommand('MAIL', getReversePathWithParams())
                }
            }

            return sendCommand('MAIL', getReversePathWithParams())
        }

        // IMPORTANT: do STARTTLS before AUTH for security
        function processEhloData() {
            setEhloProps()

            if (secured) return authAndMailPhase() // TLS already negotiated

            if (self.forceTls) {
                self.logdebug(`Using TLS for domain: ${self.todo.domain}, host: ${host}`)

                if (!obc.cfg.enableTls || !smtpProperties.tls) {
                    // Prevent further use of the non-securable socket
                    processingMail = false
                    socket.write('QUIT\r\n', 'utf8') // courtesy
                    socket.end()
                    clientPool.releaseClient(socket, mx)
                    return self.tempFail(`No TLS available but required by configuration.`)
                }

                socket.once('secure', () => {
                    // Set this flag so we don't try STARTTLS again if it
                    // is incorrectly offered at EHLO once we are secured.
                    secured = true
                    sendCommand(mx.usingLmtp ? 'LHLO' : 'EHLO', mx.bindHelo)
                })
                return sendCommand('STARTTLS')
            }
            if (!obc.cfg.enableTls) return authAndMailPhase() // TLS not enabled
            if (!smtpProperties.tls) return authAndMailPhase() // TLS not advertised by remote

            if (obtls.cfg === undefined) {
                self.logerror(`Oops, TLS config not loaded yet!`)
                return authAndMailPhase() // no outbound TLS config
            }

            // TLS is configured and available

            // TLS exclude lists checks for MX host or remote domain
            if (netUtils.ipInList(obtls.cfg.noTlsHosts, host)) return authAndMailPhase()
            if (netUtils.ipInList(obtls.cfg.noTlsHosts, self.todo.domain)) return authAndMailPhase()

            return plugins.runHooks('outbound_tls_check', self, {
                host,
                domain: self.todo.domain,
                port,
                mx,
                skip: false,
                proceed: () => {
                    // Clear to GO
                    self.logdebug(`Trying TLS for domain: ${self.todo.domain}, host: ${host}`)

                    socket.once('secure', () => {
                        // Set this flag so we don't try STARTTLS again if it
                        // is incorrectly offered at EHLO once we are secured.
                        secured = true
                        sendCommand(mx.usingLmtp ? 'LHLO' : 'EHLO', mx.bindHelo)
                    })
                    return sendCommand('STARTTLS')
                },
                skipTls: () => {
                    return authAndMailPhase()
                },
            })
        }

        let fpCalled = false

        function finishProcessingMail(success) {
            if (fpCalled) {
                return self.logerror(`finish_processing_mail called multiple times! Stack: ${new Error().stack}`)
            }
            fpCalled = true
            if (failRecips.length) {
                self.refcount++
                self.splitToNewRecipients(failRecips, 'Some recipients temporarily failed', (hmail) => {
                    self.discard()
                    hmail.tempFail(`Some recipients temp failed: ${failRecips.join(', ')}`, {
                        failRecips,
                        mx,
                    })
                })
            }
            if (bounceRecips.length) {
                self.refcount++
                self.splitToNewRecipients(bounceRecips, 'Some recipients rejected', (hmail) => {
                    self.discard()
                    hmail.bounce(`Some recipients failed: ${bounceRecips.join(', ')}`, {
                        bounceRecips,
                        mx,
                    })
                })
            }
            processingMail = false
            if (success) {
                const reason = response.join(' ')

                let hostname = mx.exchange
                if (net.isIP(hostname) && mx.fromDns && !net.isIP(mx.fromDns)) {
                    hostname = mx.fromDns
                }

                self.delivered(
                    host,
                    port,
                    mx.usingLmtp ? 'LMTP' : 'SMTP',
                    hostname,
                    reason,
                    okRecips,
                    failRecips,
                    bounceRecips,
                    secured,
                    authenticated,
                )
            } else {
                self.discard()
            }

            sendCommand('QUIT')
        }

        socket.on('line', (line) => {
            if (!processingMail && command !== 'rset') {
                if (command !== 'quit') {
                    self.logprotocol(`Received data after stopping processing: ${line}`)
                }
                return
            }
            self.logprotocol(`S: ${line}`)
            const matches = smtpRegexp.exec(line)
            if (!matches) {
                // Unrecognized response.
                self.logerror(`Unrecognized response from upstream server: ${line}`)
                processingMail = false
                // Release back to the pool and instruct it to terminate this connection
                clientPool.releaseClient(socket, mx)
                for (const rcpt of self.todo.rcptTo) {
                    self.extendRcptWithDsn(
                        rcpt,
                        DSN.protoInvalidCommand(`Unrecognized response from upstream server: ${line}`),
                    )
                }
                self.bounce(`Unrecognized response from upstream server: ${line}`, { mx })
                return
            }

            let reason
            const code = matches[1]
            const cont = matches[2]
            const extc = matches[3]
            const rest = matches[4]
            response.push(rest)
            if (cont !== ' ') return

            if (code.match(/^2/)) {
                // Successful command, fall through
            } else if (code.match(/^3/) && command !== 'data') {
                if (authenticating) {
                    const resp = response.join(' ')
                    switch (mx.authType.toUpperCase()) {
                        case 'LOGIN':
                            if (resp === 'VXNlcm5hbWU6') {
                                // Username:
                                return sendCommand(utils.base64(mx.authUser))
                            } else if (resp === 'UGFzc3dvcmQ6') {
                                // Password:
                                return sendCommand(utils.base64(mx.authPass))
                            }
                            break
                        case 'CRAM-MD5':
                            // The response is our challenge
                            return sendCommand(utils.cramMd5Response(mx.authUser, mx.authPass, resp))
                        default:
                        // This shouldn't happen...
                    }
                }
                // Error
                reason = response.join(' ')
                for (const rcpt of recipients) {
                    rcpt.dsnAction = 'delayed'
                    rcpt.dsnSmtpCode = code
                    rcpt.dsnSmtpExtc = extc
                    rcpt.dsnStatus = extc
                    rcpt.dsnSmtpResponse = response.join(' ')
                    rcpt.dsnRemoteMta = mx.exchange
                }
                sendCommand('QUIT')
                processingMail = false
                return self.tempFail(`Upstream error: ${code} ${extc ? `${extc} ` : ''}${reason}`)
            } else if (code.match(/^4/)) {
                authenticating = false
                if (/^rcpt/.test(command) || command === 'dot_lmtp') {
                    if (command === 'dot_lmtp') lastRecip = okRecips.shift()
                    // this recipient was rejected
                    reason = `${code} ${extc ? `${extc} ` : ''}${response.join(' ')}`
                    self.lognotice(`recipient ${lastRecip} deferred: ${reason}`)
                    lastRecip.reason = reason

                    lastRecip.dsnAction = 'delayed'
                    lastRecip.dsnSmtpCode = code
                    lastRecip.dsnSmtpExtc = extc
                    lastRecip.dsnStatus = extc
                    lastRecip.dsnSmtpResponse = response.join(' ')
                    lastRecip.dsnRemoteMta = mx.exchange

                    failRecips.push(lastRecip)
                    if (command === 'dot_lmtp') {
                        response = []
                        if (okRecips.length === 0) {
                            return finishProcessingMail(false)
                        }
                    }
                } else if (processingMail) {
                    reason = response.join(' ')
                    for (const rcpt of recipients) {
                        rcpt.dsnAction = 'delayed'
                        rcpt.dsnSmtpCode = code
                        rcpt.dsnSmtpExtc = extc
                        rcpt.dsnStatus = extc
                        rcpt.dsnSmtpResponse = response.join(' ')
                        rcpt.dsnRemoteMta = mx.exchange
                    }
                    sendCommand('QUIT')
                    processingMail = false
                    return self.tempFail(`Upstream error: ${code} ${extc ? `${extc} ` : ''}${reason}`)
                } else {
                    reason = response.join(' ')
                    self.lognotice(`Error - but not processing mail: ${code} ${extc ? `${extc} ` : ''}${reason}`)
                    return clientPool.releaseClient(socket, mx)
                }
            } else if (code.match(/^5/)) {
                authenticating = false
                if (command === 'ehlo') {
                    // EHLO command was rejected; fall-back to HELO
                    return sendCommand('HELO', mx.bindHelo)
                }
                if (command === 'rset') {
                    // Broken server doesn't accept RSET, terminate the connection
                    return clientPool.releaseClient(socket, mx)
                }
                reason = `${code} ${extc ? `${extc} ` : ''}${response.join(' ')}`
                if (/^rcpt/.test(command) || command === 'dot_lmtp') {
                    if (command === 'dot_lmtp') lastRecip = okRecips.shift()
                    self.lognotice(`recipient ${lastRecip} rejected: ${reason}`)
                    lastRecip.reason = reason

                    lastRecip.dsnAction = 'failed'
                    lastRecip.dsnSmtpCode = code
                    lastRecip.dsnSmtpExtc = extc
                    lastRecip.dsnStatus = extc
                    lastRecip.dsnSmtpResponse = response.join(' ')
                    lastRecip.dsnRemoteMta = mx.exchange

                    bounceRecips.push(lastRecip)
                    if (command === 'dot_lmtp') {
                        response = []
                        if (okRecips.length === 0) {
                            return finishProcessingMail(false)
                        }
                    }
                } else {
                    for (const rcpt of recipients) {
                        rcpt.dsnAction = 'failed'
                        rcpt.dsnSmtpCode = code
                        rcpt.dsnSmtpExtc = extc
                        rcpt.dsnStatus = extc
                        rcpt.dsnSmtpResponse = response.join(' ')
                        rcpt.dsnRemoteMta = mx.exchange
                    }
                    sendCommand('QUIT')
                    processingMail = false
                    return self.bounce(reason, { mx })
                }
            }

            switch (command) {
                case 'connect':
                    sendCommand('EHLO', mx.bindHelo)
                    break
                case 'connect_lmtp':
                    sendCommand('LHLO', mx.bindHelo)
                    break
                case 'lhlo':
                case 'ehlo':
                    processEhloData()
                    break
                case 'starttls': {
                    const tlsOptions = obtls.getTlsOptions(mx)
                    if (self.forceTls) tlsOptions.rejectUnauthorized = true

                    smtpProperties = {}
                    socket.upgrade(tlsOptions, (authorized, verifyError, cert, cipher) => {
                        const loginfo = {
                            verified: authorized,
                        }
                        if (cipher) {
                            loginfo.cipher = cipher.name
                            loginfo.version = cipher.version
                        }
                        if (verifyError) loginfo.error = verifyError
                        if (cert?.subject) {
                            loginfo.cn = cert.subject.CN
                            loginfo.organization = cert.subject.O
                        }
                        if (cert?.issuer) loginfo.issuer = cert.issuer.O
                        if (cert?.validTo) loginfo.expires = cert.validTo
                        if (cert?.fingerprint) loginfo.fingerprint = cert.fingerprint
                        self.loginfo('secured', loginfo)

                        if (self.forceTls && !authorized) {
                            processingMail = false
                            socket.end()
                            self.tempFail('Host failed TLS verification required by configuration.')
                            clientPool.releaseClient(socket, mx)
                        }
                    })
                    break
                }
                case 'auth':
                    authenticating = false
                    authenticated = true
                    sendCommand('MAIL', getReversePathWithParams())
                    break
                case 'helo':
                    sendCommand('MAIL', getReversePathWithParams())
                    break
                case 'mail':
                    lastRecip = recipients[recipIndex]
                    recipIndex++
                    sendCommand('RCPT', `TO:${lastRecip.format(!smtpProperties.smtputf8)}`)
                    break
                case 'rcpt':
                    if (lastRecip && code.match(/^250/)) {
                        okRecips.push(lastRecip)
                    }
                    if (recipIndex === recipients.length) {
                        // End of RCPT TOs
                        if (okRecips.length > 0) {
                            sendCommand('DATA')
                        } else {
                            finishProcessingMail(false)
                        }
                    } else {
                        lastRecip = recipients[recipIndex]
                        recipIndex++
                        sendCommand('RCPT', `TO:${lastRecip.format(!smtpProperties.smtputf8)}`)
                    }
                    break
                case 'data': {
                    const dataStream = self.dataStream()
                    dataStream.on('data', (data) => {
                        self.logdata(`C: ${data}`)
                    })
                    dataStream.on('error', (err) => {
                        self.logerror(`Reading from the data stream failed: ${err}`)
                    })
                    dataStream.on('end', () => {
                        sendCommand(mx.usingLmtp ? 'dot_lmtp' : 'dot')
                    })
                    dataStream.pipe(socket, { end: false })
                    break
                }
                case 'dot':
                    finishProcessingMail(true)
                    break
                case 'dot_lmtp':
                    if (code.match(/^2/)) lmtpRcptIdx++
                    if (lmtpRcptIdx === okRecips.length) {
                        finishProcessingMail(true)
                    }
                    break
                case 'quit':
                case 'rset':
                    clientPool.releaseClient(socket, mx)
                    break
                default:
                    // should never get here - means we did something
                    // wrong.
                    throw new Error(`Unknown command: ${command}`)
            }
        })

        if (socket.__fromPool) {
            logger.debug(this, 'got socket, trying to deliver')
            secured = socket.isEncrypted()
            logger.debug(this, `got ${secured ? 'TLS ' : ''}socket, trying to deliver`)
            sendCommand('MAIL', getReversePathWithParams())
        }
    }

    extendRcptWithDsn(rcpt, dsn) {
        rcpt.dsnCode = dsn.code
        rcpt.dsnMsg = dsn.msg
        rcpt.dsnStatus = `${dsn.cls}.${dsn.sub}.${dsn.det}`
        if (dsn.cls === 4) {
            rcpt.dsnAction = 'delayed'
        } else if (dsn.cls === 5) {
            rcpt.dsnAction = 'failed'
        }
    }

    populateBounceMessage(from, to, reason, cb) {
        let buf = ''
        const originalHeaderLines = []
        let headersDone = false
        const header = new message.Header()

        try {
            const dataStream = this.dataStream()
            dataStream.on('data', (data) => {
                if (headersDone === false) {
                    buf += data
                    let results
                    while ((results = utils.lineRegexp.exec(buf))) {
                        const thisLine = results[1]
                        if (thisLine === '\n' || thisLine === '\r\n') {
                            headersDone = true
                            break
                        }
                        buf = buf.slice(thisLine.length)
                        originalHeaderLines.push(thisLine)
                    }
                }
            })
            dataStream.on('end', () => {
                if (originalHeaderLines.length > 0) {
                    header.parse(originalHeaderLines)
                }
                this.populateBounceMessageWithHeaders(from, to, reason, header, cb)
            })
            dataStream.on('error', (err) => {
                cb(err)
            })
        } catch {
            this.populateBounceMessageWithHeaders(from, to, reason, header, cb)
        }
    }

    /**
     * Generates a bounce message
     *
     * hmail.todo.rcpt_to objects should be extended as follows:
     * - dsn_action
     * - dsn_status
     * - dsn_code
     * - dsn_msg
     *
     * - dsn_remote_mta
     *
     * Upstream code/message goes here:
     * - dsn_smtp_code
     * - dsn_smtp_extc
     * - dsn_smtp_response
     *
     * @param from
     * @param to
     * @param reason
     * @param header
     * @param cb - a callback for fn(err, message_body_lines)
     */
    populateBounceMessageWithHeaders(from, to, reason, header, cb) {
        const CRLF = '\r\n'

        const originalMessageId = header.get('Message-Id')

        const bounceMsg = config.get('outbound.bounce_message', 'data')
        const bounceMsgHtml = config.get('outbound.bounce_message_html', 'data')
        const bounceMsgImage = config.get('outbound.bounce_message_image', 'data')

        const bounceHeaderLines = []
        const bounceBodyLines = []
        const bounceHtmlLines = []
        const bounceImageLines = []
        let bounceHeadersDone = false

        const values = {
            date: utils.dateToStr(new Date()),
            me: netUtils.getPrimaryHostName(),
            from,
            to,
            subject: header.getDecoded('Subject').trim(),
            recipients: this.todo.rcptTo.join(', '),
            reason,
            extendedReason: this.todo.rcptTo
                .map((recip) => {
                    if (recip.reason) {
                        return `${recip.original}: ${recip.reason}`
                    }
                })
                .join('\n'),
            pid: process.pid,
            msgid: `<${utils.uuid()}@${netUtils.getPrimaryHostName()}>`,
        }

        for (let line of bounceMsg) {
            line = line.replace(/\{(\w+)\}/g, (i, word) => values[word] || '?')

            if (bounceHeadersDone === false && line === '') {
                bounceHeadersDone = true
            } else if (bounceHeadersDone === false) {
                bounceHeaderLines.push(line)
            } else if (bounceHeadersDone === true) {
                bounceBodyLines.push(line)
            }
        }

        const escapedChars = {
            '&': 'amp',
            '<': 'lt',
            '>': 'gt',
            '"': 'quot',
            "'": 'apos',
            '\r': '#10',
            '\n': '#13',
        }
        const escapePattern = new RegExp(`[${Object.keys(escapedChars).join('')}]`, 'g')

        for (let line of bounceMsgHtml) {
            line = line.replace(/\{(\w+)\}/g, (i, word) => {
                if (word in values) {
                    return String(values[word]).replace(escapePattern, (m) => `&${escapedChars[m]};`)
                } else {
                    return '?'
                }
            })

            bounceHtmlLines.push(line)
        }

        for (const line of bounceMsgImage) {
            bounceImageLines.push(line)
        }

        const boundary = `boundary_${utils.uuid()}`
        const bounceBody = []

        for (const line of bounceHeaderLines) {
            bounceBody.push(`${line}${CRLF}`)
        }
        bounceBody.push(
            `Content-Type: multipart/report; report-type=delivery-status;${CRLF}    boundary="${boundary}"${CRLF}`,
        )
        // Adding references to original msg id
        if (originalMessageId != '') {
            bounceBody.push(`References: ${originalMessageId.replace(/(\r?\n)*$/, '')}${CRLF}`)
        }

        bounceBody.push(CRLF)
        bounceBody.push(`This is a MIME-encapsulated message.${CRLF}`)
        bounceBody.push(CRLF)

        let boundaryIncr = ''
        if (bounceHtmlLines.length > 1) {
            boundaryIncr = 'a'
            bounceBody.push(`--${boundary}${CRLF}`)
            bounceBody.push(`Content-Type: multipart/related; boundary="${boundary}${boundaryIncr}"${CRLF}`)
            bounceBody.push(CRLF)
            bounceBody.push(`--${boundary}${boundaryIncr}${CRLF}`)
            boundaryIncr = 'b'
            bounceBody.push(`Content-Type: multipart/alternative; boundary="${boundary}${boundaryIncr}"${CRLF}`)
            bounceBody.push(CRLF)
        }

        bounceBody.push(`--${boundary}${boundaryIncr}${CRLF}`)
        bounceBody.push(`Content-Type: text/plain; charset=us-ascii${CRLF}`)
        bounceBody.push(CRLF)
        for (const line of bounceBodyLines) {
            bounceBody.push(`${line}${CRLF}`)
        }
        bounceBody.push(CRLF)

        if (bounceHtmlLines.length > 1) {
            bounceBody.push(`--${boundary}${boundaryIncr}${CRLF}`)
            bounceBody.push(`Content-Type: text/html; charset=us-ascii${CRLF}`)
            bounceBody.push(CRLF)
            for (const line of bounceHtmlLines) {
                bounceBody.push(`${line}${CRLF}`)
            }
            bounceBody.push(CRLF)
            bounceBody.push(`--${boundary}${boundaryIncr}--${CRLF}`)

            if (bounceImageLines.length > 1) {
                boundaryIncr = 'a'
                bounceBody.push(`--${boundary}${boundaryIncr}${CRLF}`)
                //bounce_body.push(`Content-Type: text/html; charset=us-ascii${CRLF}`);
                //bounce_body.push(CRLF);
                for (const line of bounceImageLines) {
                    bounceBody.push(`${line}${CRLF}`)
                }
                bounceBody.push(CRLF)
                bounceBody.push(`--${boundary}${boundaryIncr}--${CRLF}`)
            }
        }

        bounceBody.push(`--${boundary}${CRLF}`)
        bounceBody.push(`Content-type: message/delivery-status${CRLF}`)
        bounceBody.push(CRLF)
        if (originalMessageId != '') {
            bounceBody.push(`Original-Envelope-Id: ${originalMessageId.replace(/(\r?\n)*$/, '')}${CRLF}`)
        }
        bounceBody.push(`Reporting-MTA: dns;${netUtils.getPrimaryHostName()}${CRLF}`)
        if (this.todo.queueTime) {
            bounceBody.push(`Arrival-Date: ${utils.dateToStr(new Date(this.todo.queueTime))}${CRLF}`)
        }
        for (const rcptTo of this.todo.rcptTo) {
            bounceBody.push(CRLF)
            bounceBody.push(`Final-Recipient: rfc822;${rcptTo.address}${CRLF}`)
            let dsnAction = null
            if (rcptTo.dsnAction) {
                dsnAction = rcptTo.dsnAction
            } else if (rcptTo.dsnCode) {
                if (/^5/.exec(rcptTo.dsnCode)) {
                    dsnAction = 'failed'
                } else if (/^4/.exec(rcptTo.dsnCode)) {
                    dsnAction = 'delayed'
                } else if (/^2/.exec(rcptTo.dsnCode)) {
                    dsnAction = 'delivered'
                }
            } else if (rcptTo.dsnSmtpCode) {
                if (/^5/.exec(rcptTo.dsnSmtpCode)) {
                    dsnAction = 'failed'
                } else if (/^4/.exec(rcptTo.dsnSmtpCode)) {
                    dsnAction = 'delayed'
                } else if (/^2/.exec(rcptTo.dsnSmtpCode)) {
                    dsnAction = 'delivered'
                }
            }
            if (dsnAction != null) {
                bounceBody.push(`Action: ${dsnAction}${CRLF}`)
            }
            if (rcptTo.dsnStatus) {
                let { dsnStatus } = rcptTo
                if (rcptTo.dsnCode || rcptTo.dsnMsg) {
                    dsnStatus += ' ('
                    if (rcptTo.dsnCode) {
                        dsnStatus += rcptTo.dsnCode
                    }
                    if (rcptTo.dsnCode || rcptTo.dsnMsg) {
                        dsnStatus += ' '
                    }
                    if (rcptTo.dsnMsg) {
                        dsnStatus += rcptTo.dsnMsg
                    }
                    dsnStatus += ')'
                }
                bounceBody.push(`Status: ${dsnStatus}${CRLF}`)
            }
            if (rcptTo.dsnRemoteMta) {
                bounceBody.push(`Remote-MTA: ${rcptTo.dsnRemoteMta}${CRLF}`)
            }
            let diagCode = null
            if (rcptTo.dsnSmtpCode || rcptTo.dsnSmtpExtc || rcptTo.dsnSmtpResponse) {
                diagCode = 'smtp;'
                if (rcptTo.dsnSmtpCode) {
                    diagCode += `${rcptTo.dsnSmtpCode} `
                }
                if (rcptTo.dsnSmtpExtc) {
                    diagCode += `${rcptTo.dsnSmtpExtc} `
                }
                if (rcptTo.dsnSmtpResponse) {
                    diagCode += `${rcptTo.dsnSmtpResponse} `
                }
            }
            if (diagCode != null) {
                bounceBody.push(`Diagnostic-Code: ${diagCode}${CRLF}`)
            }
        }
        bounceBody.push(CRLF)

        bounceBody.push(`--${boundary}${CRLF}`)
        bounceBody.push(`Content-Description: Undelivered Message Headers${CRLF}`)
        bounceBody.push(`Content-Type: text/rfc822-headers${CRLF}`)
        bounceBody.push(CRLF)
        for (const line of header.headerList) {
            bounceBody.push(line)
        }
        bounceBody.push(CRLF)

        bounceBody.push(`--${boundary}--${CRLF}`)

        cb(null, bounceBody)
    }

    bounce(err, opts) {
        this.loginfo(`bouncing mail: ${err}`)
        if (!this.todo) {
            this.once('ready', () => {
                this._bounce(err, opts)
            })
            return
        }
        this._bounce(err, opts)
    }

    _bounce(err, opts) {
        err = new Error(err)
        if (opts) {
            err.mx = opts.mx
            err.deferredRcpt = opts.failRecips
            err.bouncedRcpt = opts.bounceRecips
        }
        this.bounceError = err
        plugins.runHooks('bounce', this, err)
    }

    bounceRespond(retval) {
        if (retval !== constants.cont) {
            this.loginfo(`Plugin responded with: ${retval}. Not sending bounce.`)
            return this.discard() // calls next_cb
        }

        const self = this
        const err = this.bounceError

        if (!this.todo.mailFrom.user) {
            // double bounce - mail was already a bounce
            return this.doubleBounce('Mail was already a bounce')
        }

        const from = new Address('<>')
        const recip = new Address(this.todo.mailFrom.user, this.todo.mailFrom.host)
        this.populateBounceMessage(from, recip, err, function (err2, dataLines) {
            if (err2) {
                return self.doubleBounce(`Error populating bounce message: ${err2}`)
            }

            self.outbound.sendEmail(
                from,
                recip,
                dataLines.join(''),
                (code) => {
                    if (code === constants.deny) {
                        // failed to even queue the mail
                        return self.doubleBounce('Unable to queue the bounce message. Not sending bounce!')
                    }
                    self.discard()
                },
                { origin: self },
            )
        })
    }

    doubleBounce(err) {
        this.lognotice(`Double bounce: ${err}`)
        fs.unlink(this.path).catch(() => {})
        this.nextCb()
        // TODO: fill this in... ?
        // One strategy is perhaps log to an mbox file. What do other servers do?
        // Another strategy might be delivery "plugins" to cope with this.
    }

    delivered(ip, port, mode, host, response, okRecips, failRecips, bounceRecips, secured, authenticated) {
        const delay = (Date.now() - this.todo.queueTime) / 1000
        this.lognotice({
            'delivered file': this.filename,
            domain: this.todo.domain,
            host,
            ip,
            port,
            mode,
            tls: secured ? 'Y' : 'N',
            auth: authenticated ? 'Y' : 'N',
            response,
            delay,
            fails: this.numFailures,
            rcpts: `${okRecips.length}/${failRecips.length}/${bounceRecips.length}`,
        })
        plugins.runHooks('delivered', this, [host, ip, response, delay, port, mode, okRecips, secured, authenticated])
    }

    discard() {
        this.refcount--
        if (this.refcount === 0) {
            // Remove the file.
            fs.unlink(this.path).catch(() => {})
            this.nextCb()
        }
    }

    convertTempFailedToBounce(err, extra) {
        for (const rcptTo of this.todo.rcptTo) {
            rcptTo.dsnAction = 'failed'
            if (rcptTo.dsnStatus) {
                rcptTo.dsnStatus = `${rcptTo.dsnStatus}`.replace(/^4/, '5')
            }
        }
        return this.bounce(err, extra)
    }

    tempFail(err, extra) {
        logger.debug(this, `Temp fail for: ${err}`)
        this.numFailures++

        // Test for max failures which is configurable.
        if (this.numFailures > obc.cfg.tempFailIntervals.length) {
            return this.convertTempFailedToBounce(`Too many failures (${err})`, extra)
        }

        const delay = obc.cfg.tempFailIntervals[this.numFailures - 1]

        plugins.runHooks('deferred', this, { delay, err, ...(extra || {}) })
    }

    async deferredRespond(retval, msg, params) {
        if (retval !== constants.cont && retval !== constants.denysoft) {
            this.loginfo(`plugin responded with: ${retval}. Not deferring. Deleting mail.`)
            return this.discard() // calls next_cb
        }

        let delay = params.delay * 1000

        if (retval === constants.denysoft) {
            delay = parseInt(msg, 10) * 1000
        }

        this.loginfo(`Temp failing ${this.filename} for ${delay / 1000} seconds: ${params.err}`)
        const parts = _qfile.parts(this.filename)
        parts.nextAttempt = Date.now() + delay
        parts.attempts = this.numFailures
        const newFilename = _qfile.name(parts)

        try {
            await fs.rename(this.path, path.join(this.queue.queueDir, newFilename))
            this.path = path.join(this.queue.queueDir, newFilename)
            this.filename = newFilename

            this.nextCb()

            this.queue.tempFailQueue.add(this.filename, delay, () => {
                this.queue.deliveryQueue.push(this)
            })
        } catch (err) {
            return this.bounce(`Error re-queueing email: ${err}`)
        }
    }

    // The following handler impacts outgoing mail. It removes the queue file.
    deliveredRespond(retval, msg) {
        if (retval !== constants.cont && retval !== constants.ok) {
            this.logwarn('delivered plugin responded', { retval, msg })
        }
        this.discard()
    }

    // These hooks deliberately use the established Haraka callback pipeline.
    // Plugins communicate their policy by mutating `attempt`, then calling
    // next()/CONT; no Redis- or cache-specific API leaks into outbound.
    outboundTlsCheckRespond(_retval, _msg, attempt) {
        if (attempt?.skip) {
            this.loginfo(`TLS skipped for ${attempt.host}${attempt.skipReason ? `: ${attempt.skipReason}` : ''}`)
            return attempt.skipTls()
        }
        return attempt?.proceed?.()
    }

    outboundTlsFailedRespond(_retval, _msg, attempt) {
        return attempt?.resume?.()
    }

    getForceTls(mx) {
        if (!mx.exchange) return false
        if (!obtls.cfg.forceTlsHosts) return false

        if (netUtils.ipInList(obtls.cfg.forceTlsHosts, mx.exchange)) {
            this.logdebug(`Forcing TLS for host ${mx.exchange}`)
            return true
        }

        if (mx.fromDns) {
            // the MX was looked up in DNS and already resolved to IP(s).
            // This checks the hostname.
            if (netUtils.ipInList(obtls.cfg.forceTlsHosts, mx.fromDns)) {
                this.logdebug(`Forcing TLS for host ${mx.fromDns}`)
                return true
            }
        }

        if (netUtils.ipInList(obtls.cfg.forceTlsHosts, this.todo.domain)) {
            this.logdebug(`Forcing TLS for domain ${this.todo.domain}`)
            return true
        }

        return false
    }

    sortMx(mxList) {
        // MXs must be sorted by priority.
        const sorted = mxList.sort((a, b) => a.priority - b.priority)

        // Matched priorities must be randomly shuffled.
        // This isn't a very good shuffle but it'll do for now.
        for (let i = 0, l = sorted.length - 1; i < l; i++) {
            if (sorted[i].priority === sorted[i + 1].priority) {
                if (Math.round(Math.random())) {
                    // 0 or 1
                    const j = sorted[i]
                    sorted[i] = sorted[i + 1]
                    sorted[i + 1] = j
                }
            }
        }

        return sorted
    }

    splitToNewRecipients(recipients, response, cb) {
        const hmail = this
        if (recipients.length === hmail.todo.rcptTo.length) {
            // Split to new for no reason - increase refcount and return self
            hmail.refcount++
            return cb(hmail)
        }
        const fname = _qfile.name()
        const tmpPath = path.join(this.queue.queueDir, `${_qfile.platformDOT}${fname}`)
        const ws = new FsyncWriteStream(tmpPath, {
            flags: constants.writeExcl,
        })
        function errHandler(err, location) {
            logger.error(this, `Error while splitting to new recipients (${location}): ${err}`)
            for (const rcpt of hmail.todo.rcptTo) {
                hmail.extendRcptWithDsn(rcpt, DSN.sysUnspecified(`Error splitting to new recipients: ${err}`))
            }
            hmail.bounce(`Error splitting to new recipients: ${err}`)
        }

        ws.on('error', (err) => {
            errHandler(err, 'tmp file writer')
        })

        let writing = false

        function writeMore() {
            if (writing) return
            writing = true
            const rs = hmail.dataStream()
            rs.pipe(ws, { end: false })
            rs.on('error', (err) => {
                errHandler(err, 'hmail.data_stream reader')
            })
            rs.on('end', async () => {
                try {
                    await ws.close()
                    const destPath = path.join(this.queue.queueDir, fname)
                    await fs.rename(tmpPath, destPath)
                    const splitMail = new HMailItem(fname, destPath, hmail.notes, this.queue, this.outbound)
                    splitMail.once('ready', () => {
                        cb(splitMail)
                    })
                } catch (err) {
                    errHandler(err, 'tmp file close/rename')
                }
            })
        }

        ws.on('error', (err) => {
            logger.error(this, `Unable to write queue file (${fname}): ${err}`)
            ws.destroy()
            for (const rcpt of hmail.todo.rcptTo) {
                hmail.extendRcptWithDsn(rcpt, DSN.sysUnspecified(`Error re-queueing some recipients: ${err}`))
            }
            hmail.bounce(`Error re-queueing some recipients: ${err}`)
        })

        const newTodo = JSON.parse(JSON.stringify(hmail.todo))
        newTodo.rcptTo = recipients
        this.outbound.buildTodo(newTodo, ws, writeMore)
    }
}


HMailItem.obtls = obtls
HMailItem.setOutbound = (api) => {
    outbound = api
}
HMailItem.setQueue = (api) => {
    defaultQueue = api
}

logger.addLogMethods(HMailItem)

const smtpRegexp = /^([2345]\d\d)([ -])#?(?:(\d\.\d\.\d)\s)?(.*)/

export default HMailItem
export { obtls }
export const setOutbound = HMailItem.setOutbound
export const setQueue = HMailItem.setQueue
