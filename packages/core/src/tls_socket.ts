import clusterModule from 'node:cluster'
import { createRequire } from 'node:module'
import netModule from 'node:net'
import pathModule from 'node:path'
import childProcessmodule from 'node:child_process'
import streamModule from 'node:stream'
import tlsModule from 'node:tls'
import utilModule from 'node:util'
import configModule from '@tarakamail/config'
import notesModule from '@tarakamail/notes'
import loggerModule from './logger'
const require = createRequire(import.meta.url)


const cluster = clusterModule
const net = netModule
const path = pathModule
const { spawn } = childProcessmodule
const stream = streamModule
const tls = tlsModule
const util = utilModule

export function createTlsContext(options = {}) {
const api = {}
const cluster = options.cluster ?? clusterModule
const net = options.net ?? netModule
const path = pathModule
const spawn = options.spawn ?? childProcessmodule.spawn
const stream = streamModule
const tls = options.tls ?? tlsModule
const util = utilModule

// npm packages
api.config = options.config ?? configModule // exported for tests
const Notes = notesModule

const log = options.logger ?? loggerModule

const certsByHost = new Notes()
const ctxByHost = {}
let ocsp
let ocspCache

// provides a common socket for attaching
// and detaching from either main socket, or crypto socket
class pluggableStream extends stream.Stream {
    constructor(socket) {
        super()
        this.readable = this.writable = true
        this._timeout = 0
        this._keepalive = false
        this._writeState = true
        this._pending = []
        this._pendingCallbacks = []
        if (socket) this.attach(socket)
    }

    pause() {
        if (this.targetsocket.pause) {
            this.targetsocket.pause()
            this.readable = false
        }
    }

    resume() {
        if (this.targetsocket.resume) {
            this.readable = true
            this.targetsocket.resume()
        }
    }

    attach(socket) {
        this.targetsocket = socket
        this.targetsocket.on('data', (data) => {
            this.emit('data', data)
        })
        this.targetsocket.on('connect', (a, b) => {
            this.emit('connect', a, b)
        })
        this.targetsocket.on('secureConnect', (a, b) => {
            this.emit('secureConnect', a, b)
            this.emit('secure', a, b)
        })
        this.targetsocket.on('secure', (a, b) => {
            this.emit('secure', a, b)
        })
        this.targetsocket.on('end', () => {
            this.writable = this.targetsocket.writable
            this.emit('end')
        })
        this.targetsocket.on('close', (hadError) => {
            this.writable = this.targetsocket.writable
            this.emit('close', hadError)
        })
        this.targetsocket.on('drain', () => {
            this.emit('drain')
        })
        this.targetsocket.once('error', (exception) => {
            this.writable = this.targetsocket.writable
            exception.source = 'tls'
            if (this.listenerCount('error') > 0) this.emit('error', exception)
        })
        this.targetsocket.on('timeout', () => {
            this.emit('timeout')
        })
        if (this.targetsocket.remotePort) {
            this.remotePort = this.targetsocket.remotePort
        }
        if (this.targetsocket.remoteAddress) {
            this.remoteAddress = this.targetsocket.remoteAddress
        }
        if (this.targetsocket.localPort) {
            this.localPort = this.targetsocket.localPort
        }
        if (this.targetsocket.localAddress) {
            this.localAddress = this.targetsocket.localAddress
        }
    }

    clean() {
        if (this.targetsocket?.removeAllListeners) {
            for (const name of ['data', 'secure', 'secureConnect', 'end', 'close', 'error', 'drain']) {
                this.targetsocket.removeAllListeners(name)
            }
        }
        this.targetsocket = {}
        this.targetsocket.write = () => {}
    }

    write(data, encoding, callback) {
        if (this.targetsocket.write) {
            return this.targetsocket.write(data, encoding, callback)
        }
        return false
    }

    end(data, encoding) {
        if (this.targetsocket.end) {
            return this.targetsocket.end(data, encoding)
        }
    }

    destroySoon() {
        if (this.targetsocket.destroySoon) {
            return this.targetsocket.destroySoon()
        }
    }

    destroy() {
        if (this.targetsocket.destroy) {
            return this.targetsocket.destroy()
        }
    }

    setKeepAlive(bool) {
        this._keepalive = bool
        return this.targetsocket.setKeepAlive(bool)
    }

    setNoDelay(/* true||false */) {}

    unref() {
        return this.targetsocket.unref()
    }

    setTimeout(timeout) {
        this._timeout = timeout
        return this.targetsocket.setTimeout(timeout)
    }

    isEncrypted() {
        return this.targetsocket.encrypted
    }

    isSecure() {
        return this.targetsocket.encrypted && this.targetsocket.authorized
    }
}

api.parseX509 = async (string) => {
    const res = {}
    if (!string) return res

    const keyRe = /([-]+BEGIN (?:\w+ )?PRIVATE KEY[-]+[^-]*[-]+END (?:\w+ )?PRIVATE KEY[-]+)/gm
    res.keys = string.match(keyRe)

    const certRe = /([-]+BEGIN CERTIFICATE[-]+[^-]*[-]+END CERTIFICATE[-]+)/gm
    res.chain = string.match(certRe)

    if (res.chain?.length) {
        // it's cleaner to call openssl with each of -enddate, -subject, etc, but it costs
        // 40-50ms per spawn with node v21 on a M1 MBP
        const raw = await openssl(res.chain[0], 'x509', '-noout', '-enddate', '-subject', '-ext', 'subjectAltName')
        if (!raw) return res

        res.expire = new Date(raw.match(/notAfter=(.* [A-Z]{3})/)[1])

        const match = /CN\s*=\s*([^/\s,]+)/.exec(raw)
        if (match && match[1]) res.names = [match[1]]

        for (let name of Array.from(raw.matchAll(/DNS:([^\s,]+)/gm), (m) => m[0])) {
            name = name.replace('DNS:', '')
            if (!res.names.includes(name)) res.names.push(name)
        }
    }

    return res
}

api.loadTlsIni = (opts) => {
    log.info('loading tls.ini')

    const cfg = api.config.get(
        'tls.ini',
        {
            booleans: [
                '-redis.disable_for_failed_hosts',

                // wildcards match in any section and are not initialized
                '*.requestCert',
                '*.rejectUnauthorized',
                '*.honorCipherOrder',
                '*.enableOCSPStapling',
                '*.requestOCSP',

                // explicitely declared booleans are initialized
                '+main.requestCert',
                '-main.rejectUnauthorized',
                '+main.honorCipherOrder',
                '-main.requestOCSP',
                '-main.mutual_tls',
            ],
        },
        () => {
            api.loadTlsIni()
        },
    )

    if (cfg.noTlsHosts === undefined) cfg.noTlsHosts = {}
    if (cfg.mutualAuthHosts === undefined) cfg.mutualAuthHosts = {}
    if (cfg.mutualAuthHostsExclude === undefined) cfg.mutualAuthHostsExclude = {}

    if (cfg.main.enableOCSPStapling !== undefined) {
        log.error('deprecated setting enableOCSPStapling in tls.ini')
        cfg.main.requestOCSP = cfg.main.enableOCSPStapling
    }

    if (ocsp === undefined && cfg.main.requestOCSP) {
        try {
            ocsp = require('@haraka/ocsp')
            log.debug('ocsp loaded')
            ocspCache = new ocsp.Cache()
        } catch (ignore) {
            log.notice('OCSP Stapling not available.')
        }
    }

    if (cfg.main.requireAuthorized === undefined) {
        cfg.main.requireAuthorized = []
    } else if (!Array.isArray(cfg.main.requireAuthorized)) {
        cfg.main.requireAuthorized = [cfg.main.requireAuthorized]
    }

    if (!Array.isArray(cfg.main.noStarttlsPorts)) cfg.main.noStarttlsPorts = []

    api.cfg = cfg

    if (!opts || opts.role === 'server') {
        api.applySocketOpts('*')
        api.loadDefaultOpts()
    }

    return cfg
}

// Build a client tls_options, merges a consumers own [tls] section
// over tls.ini [main].
api.loadPluginTlsOptions = (pluginTlsCfg = {}) => {
    const tlsCfg = api.loadTlsIni({ role: 'client' })
    const cfg = JSON.parse(JSON.stringify(pluginTlsCfg))
    // Accept legacy configuration objects at this boundary, while keeping the
    // in-memory API consistently camel-cased.
    for (const [legacyName, camelName] of [
        ['no_tls_hosts', 'noTlsHosts'],
        ['force_tls_hosts', 'forceTlsHosts'],
    ]) {
        if (cfg[camelName] === undefined && cfg[legacyName] !== undefined) {
            cfg[camelName] = cfg[legacyName]
        }
        delete cfg[legacyName]
    }

    // Inheritance from tls.ini [main] deliberately omits no_tls_hosts: the
    // [main].no_tls_hosts list is documented as inbound-only; outbound and
    // queue plugins should opt in explicitly via their own section.
    const inheritableOpts = [
        'key',
        'cert',
        'ciphers',
        'minVersion',
        'dhparam',
        'requestCert',
        'honorCipherOrder',
        'rejectUnauthorized',
        'forceTlsHosts',
    ]
    for (const opt of inheritableOpts) {
        if (cfg[opt] !== undefined) continue // set in plugin [tls]
        if (tlsCfg.main[opt] === undefined) continue // unset in tls.ini [main]
        cfg[opt] = tlsCfg.main[opt]
    }

    // Resolve key/cert/dhparam file references to buffers. Drop empty results
    // so we never pass null to tls.connect.
    for (const k of ['key', 'cert', 'dhparam']) {
        if (!cfg[k]) {
            delete cfg[k]
            continue
        }
        const ref = Array.isArray(cfg[k]) ? cfg[k][0] : cfg[k]
        const bin = api.config.get(ref, 'binary')
        if (bin) cfg[k] = bin
        else delete cfg[k]
    }

    for (const k of ['noTlsHosts', 'forceTlsHosts']) {
        if (!cfg[k]) {
            cfg[k] = []
            continue
        }
        if (!Array.isArray(cfg[k])) cfg[k] = [cfg[k]]
    }

    return cfg
}

api.applySocketOpts = (name) => {
    // https://nodejs.org/api/tls.html#tls_new_tls_tlssocket_socket_options
    const TLSSocketOptions = [
        // 'server'        // manually added
        'isServer',
        'requestCert',
        'rejectUnauthorized',
        'NPNProtocols',
        'ALPNProtocols',
        'session',
        'requestOCSP',
        'secureContext',
        'SNICallback',
    ]

    // https://nodejs.org/api/tls.html#tls_tls_createsecurecontext_options
    const createSecureContextOptions = [
        'key',
        'cert',
        'dhparam',
        'pfx',
        'passphrase',
        'ca',
        'crl',
        'ciphers',
        'minVersion',
        'honorCipherOrder',
        'ecdhCurve',
        'secureProtocol',
        'secureOptions',
        'sessionIdContext',
    ]

    for (const opt of [...TLSSocketOptions, ...createSecureContextOptions]) {
        if (api.cfg[name] && api.cfg[name][opt] !== undefined) {
            // if the setting exists in tls.ini [name]
            certsByHost.set([name, opt], api.cfg[name][opt])
        } else if (api.cfg.main[opt] !== undefined) {
            // save settings in tls.ini [main] to each CN
            certsByHost.set([name, opt], api.cfg.main[opt])
        } else {
            // defaults
            switch (opt) {
                case 'sessionIdContext':
                    certsByHost.set([name, opt], 'haraka')
                    break
                case 'isServer':
                    certsByHost.set([name, opt], true)
                    break
                case 'key':
                    certsByHost.set([name, opt], 'tls_key.pem')
                    break
                case 'cert':
                    certsByHost.set([name, opt], 'tls_cert.pem')
                    break
                case 'dhparam':
                    certsByHost.set([name, opt], 'dhparams.pem')
                    break
                case 'SNICallback':
                    certsByHost.set([name, opt], api.SNICallback)
                    break
            }
        }
    }
}

api.loadDefaultOpts = () => {
    const cfg = certsByHost['*']

    if (cfg.dhparam && typeof cfg.dhparam === 'string') {
        log.debug(`loading dhparams from ${cfg.dhparam}`)
        certsByHost.set('*.dhparam', api.config.get(cfg.dhparam, 'binary'))
    }

    if (cfg.ca && typeof cfg.ca === 'string') {
        log.info(`loading CA certs from ${cfg.ca}`)
        certsByHost.set('*.ca', api.config.get(cfg.ca, 'binary'))
    }

    // make non-array key/cert option into Arrays with one entry
    if (!Array.isArray(cfg.key)) cfg.key = [cfg.key]
    if (!Array.isArray(cfg.cert)) cfg.cert = [cfg.cert]

    if (cfg.key.length !== cfg.cert.length) {
        log.error(`number of keys (${cfg.key.length}) not equal to certs (${cfg.cert.length}).`)
    }

    // if key file has already been loaded, it'll be a Buffer.
    if (typeof cfg.key[0] === 'string') {
        // turn key/cert file names into actual key/cert binary data
        const asArray = cfg.key.map((keyFileName) => {
            if (!keyFileName) return
            const key = api.config.get(keyFileName, 'binary')
            if (!key) {
                log.error(`tls key ${path.join(api.config.rootPath, keyFileName)} could not be loaded.`)
            }
            return key
        })
        certsByHost.set('*.key', asArray)
    }

    if (typeof cfg.cert[0] === 'string') {
        const asArray = cfg.cert.map((certFileName) => {
            if (!certFileName) return
            const cert = api.config.get(certFileName, 'binary')
            if (!cert) {
                log.error(`tls cert ${path.join(api.config.rootPath, certFileName)} could not be loaded.`)
            }
            return cert
        })
        certsByHost.set('*.cert', asArray)
    }

    if (cfg.cert[0] && cfg.key[0]) {
        api.tlsValid = true

        // now that all opts are applied, generate TLS context
        api.ensureDhparams(() => {
            ctxByHost['*'] = tls.createSecureContext(cfg)
        })
    }
}

api.SNICallback = function (servername, sniDone) {
    log.debug(`SNI servername: ${servername}`)

    sniDone(null, ctxByHost[servername] || ctxByHost['*'])
}

api.getCertsDir = async (tlsDir) => {
    const r = {}
    const watcher = async () => {
        api.getCertsDir(tlsDir)
    }
    const dirOpts = { type: 'binary', watchCb: watcher }

    const files = await api.config.getDir(tlsDir, dirOpts)
    for (const file of files) {
        try {
            r[file.path] = await api.parseX509(file.data.toString())
        } catch (err) {
            log.debug(err.message)
        }
    }

    log.debug(`found ${Object.keys(r).length} files in config/tls`)
    if (Object.keys(r).length === 0) return

    const s = {} // certs by name (CN)

    for (const fp in r) {
        if (r[fp].expire && r[fp].expire < new Date()) {
            log.error(`${fp} expired on ${r[fp].expire}`)
        }

        // a file with a key and no cert, get name from file
        if (!r[fp].names) r[fp].names = [path.parse(fp).name]

        for (let name of r[fp].names) {
            if (name[0] === '_') name = name.replace('_', '*') // windows
            if (s[name] === undefined) s[name] = {}
            if (!s[name].key && r[fp].keys) s[name].key = r[fp].keys[0]
            if (!s[name].cert && r[fp].chain) {
                s[name].cert = r[fp].chain[0]
                s[name].file = fp
            }
        }
    }

    for (const cn in s) {
        if (!s[cn].cert || !s[cn].key) {
            delete s[cn]
            continue
        }

        api.applySocketOpts(cn) // from tls.ini
        certsByHost.set([cn, 'cert'], Buffer.from(s[cn].cert))
        certsByHost.set([cn, 'key'], Buffer.from(s[cn].key))
        certsByHost.set([cn, 'dhparam'], certsByHost['*'].dhparam, true)

        // all opts are applied, generate TLS context
        try {
            ctxByHost[cn] = tls.createSecureContext(certsByHost.get([cn]))
        } catch (err) {
            log.error(`CN '${cn}' loading got: ${err.message}`)
            delete ctxByHost[cn]
            delete certsByHost[cn]
        }
    }

    log.info(`found ${Object.keys(s).length} TLS certs in config/tls`)

    return certsByHost // used only by tests
}

function openssl(crt, ...params) {
    return new Promise((resolve) => {
        let crtTxt = ''
        let errTxt = ''

        const o = spawn('openssl', params, { timeout: 2000 })
        o.stdout.on('data', (data) => {
            crtTxt += data
        })

        o.stderr.on('data', (data) => {
            errTxt += data
        })

        o.on('close', (code) => {
            if (code !== 0) {
                log.error(`openssl ${params.join(' ')} failed with code ${code}: ${errTxt.trim()}`)
            }
            resolve(crtTxt)
        })

        o.stdin.write(crt)
        o.stdin.write('\n')
    })
}

api.getSocketOpts = async (name) => {
    // startup time, load the config/tls dir
    if (!certsByHost['*']) api.loadTlsIni()

    try {
        await api.getCertsDir('tls')
    } catch (err) {
        if (err.code !== 'ENOENT') {
            log.error(err.message)
        }
    }

    return certsByHost[name] || certsByHost['*']
}

function pipe(cleartext, socket) {
    cleartext.socket = socket

    function onError() {}

    function onClose() {
        socket.removeListener('error', onError)
        socket.removeListener('close', onClose)
    }

    socket.on('error', onError)
    socket.on('close', onClose)
}

api.ensureDhparams = (done) => {
    // empty/missing dhparams file
    if (certsByHost['*'].dhparam) {
        return done(null, certsByHost['*'].dhparam)
    }

    if (cluster.isWorker) return // only once, on the master process

    const filePath = api.cfg.main.dhparam || 'dhparams.pem'
    const fpResolved = path.resolve(api.config.rootPath, filePath)

    log.info(`Generating a 2048 bit dhparams file at ${fpResolved}`)

    const o = spawn('openssl', ['dhparam', '-out', fpResolved, '2048'], { timeout: 30000 })
    o.stdout.on('data', (data) => {
        // normally empty output
        log.debug(data)
    })

    o.stderr.on('data', () => {
        // this is the status gibberish `openssl dhparam` spews as it works
    })

    o.on('close', (code) => {
        if (code !== 0) {
            return done(`Error code: ${code}`)
        }

        log.info(`Saved to ${fpResolved}`)
        const content = api.config.get(filePath, 'binary')

        certsByHost.set('*.dhparam', content)
        done(null, certsByHost['*'].dhparam)
    })
}

api.addOCSP = (server) => {
    if (!ocsp) {
        log.debug(`addOCSP: 'ocsp' not available`)
        return
    }

    if (server.listenerCount('OCSPRequest') > 0) {
        log.debug('OCSPRequest already listening')
        return
    }

    log.debug('adding OCSPRequest listener')
    server.on('OCSPRequest', (cert, issuer, ocrCb) => {
        log.debug(`OCSPRequest: ${cert}`)
        ocsp.getOCSPURI(cert, async (err, uri) => {
            log.debug(`OCSP Request, URI: ${uri}, err=${err}`)
            if (err) return ocrCb(err)
            if (uri === null) return ocrCb() // not working OCSP server

            const req = ocsp.request.generate(cert, issuer)
            const cached = await ocspCache.probe(req.id)

            if (cached) {
                log.debug(`OCSP cache: ${util.inspect(cached)}`)
                return ocrCb(null, cached.response)
            }

            const options = {
                url: uri,
                ocsp: req.data,
            }

            log.debug(`OCSP req:${util.inspect(req)}`)
            ocspCache.request(req.id, options, ocrCb)
        })
    })
}

api.shutdown = () => {
    if (ocsp) cleanOcspCache()
}
api.close = api.shutdown

function cleanOcspCache() {
    log.debug(`Cleaning ocspCache. How many keys? ${Object.keys(ocspCache.cache).length}`)
    for (const key of Object.keys(ocspCache.cache)) {
        clearTimeout(ocspCache.cache[key].timer)
    }
}

api.certsByHost = certsByHost
api.ocsp = ocsp

api.getRejectunauthorized = (rejectUnauthorized, port, portList) => {
    // console.log(`rejectUnauthorized: ${rejectUnauthorized}, port ${port}, list: ${port_list}`)

    if (rejectUnauthorized) return true

    return !!portList.includes(port)
}

function createServer(cb) {
    const server = net.createServer((cryptoSocket) => {
        const socket = new pluggableStream(cryptoSocket)

        api.addOCSP(server)

        socket.upgrade = (cb2) => {
            log.debug('Upgrading to TLS')

            socket.clean()

            cryptoSocket.removeAllListeners('data')

            const options = { ...certsByHost['*'] }
            options.server = server // TLSSocket needs server for SNI to work

            options.rejectUnauthorized = api.getRejectunauthorized(
                options.rejectUnauthorized,
                cryptoSocket.localPort,
                api.cfg.main.requireAuthorized,
            )

            const cleartext = new tls.TLSSocket(cryptoSocket, options)

            pipe(cleartext, cryptoSocket)

            cleartext
                .on('error', (exception) => {
                    exception.source = 'tls'
                    socket.emit('error', exception)
                })
                .on('secure', () => {
                    log.debug('TLS secured.')
                    socket.emit('secure')
                    const cipher = cleartext.getCipher()
                    cipher.version = cleartext.getProtocol()
                    if (cb2)
                        cb2(cleartext.authorized, cleartext.authorizationError, cleartext.getPeerCertificate(), cipher)
                })

            socket.cleartext = cleartext

            if (socket._timeout) {
                cleartext.setTimeout(socket._timeout)
            }

            cleartext.setKeepAlive(socket._keepalive)

            socket.attach(socket.cleartext)
        }

        cb(socket)
    })

    return server
}

function getCertFor(host) {
    if (host && certsByHost[host]) return certsByHost[host]
    return certsByHost['*'] // the default TLS cert
}

function connect(connOptions = {}) {
    // called by outbound/client_pool, smtp_client, plugins/spamassassin,avg,clamd,
    // plugins/auth/auth_proxy

    const cryptoSocket = net.connect(connOptions)
    const socket = new pluggableStream(cryptoSocket)

    socket.upgrade = (options, cb2) => {
        socket.clean()
        cryptoSocket.removeAllListeners('data')

        if (api.tlsValid) {
            const host = connOptions.host
            if (api.cfg === undefined) api.loadTlsIni()
            if (api.cfg.mutualAuthHosts[host]) {
                options = { ...options, ...getCertFor(api.cfg.mutualAuthHosts[host]) }
            } else if (api.cfg.mutualAuthHostsExclude[host]) {
                // send no client cert
            } else if (api.cfg.main.mutualTls) {
                options = { ...options, ...getCertFor(host) }
            }
        }
        options.socket = cryptoSocket

        const cleartext = tls.connect(options)

        pipe(cleartext, cryptoSocket)

        cleartext.on('error', (err) => {
            err.source = 'tls'
            socket.emit('error', err)
        })

        cleartext.once('secureConnect', () => {
            log.debug('client TLS secured.')
            const cipher = cleartext.getCipher()
            cipher.version = cleartext.getProtocol()
            if (cb2) cb2(cleartext.authorized, cleartext.authorizationError, cleartext.getPeerCertificate(), cipher)
        })

        socket.cleartext = cleartext

        if (socket._timeout) {
            cleartext.setTimeout(socket._timeout)
        }

        cleartext.setKeepAlive(socket._keepalive)

        socket.attach(socket.cleartext)

        log.debug('client TLS upgrade in progress, awaiting secured.')
    }

    return socket
}

api.connect = connect
api.createConnection = connect
api.Server = createServer
api.createServer = createServer

return api
}

const api = createTlsContext()
export default api
const exportedConfig = api.config
export { exportedConfig as config }
const exportedParseX509 = api.parseX509
export { exportedParseX509 as parseX509 }
const exportedLoadTlsIni = api.loadTlsIni
export { exportedLoadTlsIni as loadTlsIni }
const exportedLoadPluginTlsOptions = api.loadPluginTlsOptions
export { exportedLoadPluginTlsOptions as loadPluginTlsOptions }
const exportedApplysocketopts = api.applySocketOpts
export { exportedApplysocketopts as applySocketOpts }
const exportedLoadDefaultOpts = api.loadDefaultOpts
export { exportedLoadDefaultOpts as loadDefaultOpts }
const exportedSnicallback = api.SNICallback
export { exportedSnicallback as SNICallback }
const exportedGetCertsDir = api.getCertsDir
export { exportedGetCertsDir as getCertsDir }
const exportedGetsocketopts = api.getSocketOpts
export { exportedGetsocketopts as getSocketOpts }
const exportedEnsuredhparams = api.ensureDhparams
export { exportedEnsuredhparams as ensureDhparams }
const exportedAddocsp = api.addOCSP
export { exportedAddocsp as addOCSP }
const exportedShutdown = api.shutdown
export { exportedShutdown as shutdown }
const exportedCertsbyhost = api.certsByHost
export { exportedCertsbyhost as certsByHost }
const exportedOcsp = api.ocsp
export { exportedOcsp as ocsp }
const exportedGetRejectunauthorized = api.getRejectunauthorized
export { exportedGetRejectunauthorized as getRejectunauthorized }
const exportedConnect = api.connect
export { exportedConnect as connect }
const exportedCreateconnection = api.createConnection
export { exportedCreateconnection as createConnection }
const exportedServer = api.Server
export { exportedServer as Server }
const exportedCreateserver = api.createServer
export { exportedCreateserver as createServer }
