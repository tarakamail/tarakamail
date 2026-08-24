import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'
import { createRequire } from 'node:module'
import clusterModule from 'node:cluster'
import childProcessmodule from 'node:child_process'
import fsModule from 'node:fs'
import netModule from 'node:net'
import osModule from 'node:os'
import pathModule from 'node:path'
import tlsModule from 'node:tls'
import constantsModule from '@tarakamail/core/constants'
import netUtilsmodule from '@tarakamail/core/net'
import tlsSocketmodule from './tls-socket'
import connectionModule from './connection'
import outboundModule from './outbound'
import loggerModule from './logger'
import configModule from '@tarakamail/config'
import pluginsModule from './plugins'
import httpsModule from 'node:https'
import httpModule from 'node:http'
const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)
const require = createRequire(import.meta.url)




// smtp network server

const cluster = clusterModule
const { spawn } = childProcessmodule
const fs = fsModule
const net = netModule
const os = osModule
const path = pathModule
const tls = tlsModule
const constants = constantsModule
const netUtils = netUtilsmodule

const { endpoint } = netUtilsmodule
const packageRoot = path.resolve(__dirname, '..')

export function createServer(options = {}) {
const process = options.platform ?? globalThis.process
const scheduler = options.scheduler ?? globalThis
const tlsSocket = options.tls ?? tlsSocketmodule
const conn = options.connection ?? connectionModule
const outbound = options.outbound ?? outboundModule
const cluster = options.cluster ?? clusterModule
const Server = {}
if (options.compatibilityFacade) conn.setServer(Server)
Server.logger = options.logger ?? loggerModule
Server.config = options.config ?? configModule
Server.plugins = options.plugins ?? pluginsModule
Server.tls = tlsSocket
Server.outbound = outbound
Server.installRoot = options.installRoot ?? packageRoot
Server.invocationDir = options.invocationDir ?? Server.installRoot
Server.spawnEnvironment = options.spawnEnvironment ?? {}
Server.daemonized = options.daemonized ?? false
Server.clusterMasterPid = options.clusterMasterPid
Server.notes = {}

const { logger } = Server

// Need these here so we can run hooks
logger.addLogMethods(Server, 'server')

Server.listeners = []

Server.loadSmtpIni = () => {
    Server.cfg = Server.config.get(
        'smtp.ini',
        {
            booleans: ['-main.daemonize', '-main.graceful_shutdown'],
        },
        () => {
            Server.loadSmtpIni()
        },
    )

    if (Server.cfg.main.nodes === undefined) {
        Server.logwarn(`smtp.ini.nodes unset, using 1, see https://github.com/haraka/Haraka/wiki/Performance-Tuning`)
    }

    const defaults = {
        inactivityTimeout: 300,
        daemonLogFile: '/var/log/tarakamail.log',
        daemonPidFile: '/var/run/tarakamail.pid',
        forceShutdownTimeout: 30,
        smtpsPort: 465,
        nodes: 1,
    }

    for (const key in defaults) {
        if (Server.cfg.main[key] !== undefined) continue
        Server.cfg.main[key] = defaults[key]
    }
}

Server.loadHttpIni = () => {
    Server.http = {}
    Server.http.cfg = Server.config.get('http.ini', () => {
        Server.loadHttpIni()
    }).main
}

Server.loadConnectionIni = () => {
    Server.connection = {}
    Server.connection.cfg = Server.config.get('connection.ini', {
        booleans: ['+haproxy.enabled'],
    })
}

Server.loadConfig = () => {
    Server.loadSmtpIni()
    Server.loadHttpIni()
    Server.loadConnectionIni()
    Server._configLoaded = true
}

if (options.loadConfig !== false) Server.loadConfig()

Server.daemonize = function () {
    const c = this.cfg.main
    if (!c.daemonize) return

    if (!Server.daemonized) {
        Server.lognotice('Daemonizing...')

        const logFd = fs.openSync(c.daemonLogFile, 'a')
        const child = spawn(process.execPath, process.argv.slice(1), {
            detached: true,
            stdio: ['ignore', logFd, logFd],
            env: { ...Server.spawnEnvironment, __daemon: '1' },
            cwd: Server.invocationDir,
        })
        child.unref()
        process.exit(0)
    }

    // We are the daemon from here on...
    try {
        fs.writeFileSync(c.daemonPidFile, `${process.pid}\n`, { flag: 'wx' })
        process.on('exit', () => {
            try {
                fs.unlinkSync(c.daemonPidFile)
            } catch {}
        })
    } catch (err) {
        Server.logerror(err.message)
        logger.dumpAndExit(1)
    }
}

Server.flushQueue = async (domain) => {
    if (!Server.cluster) {
        await outbound.flushQueue(domain)
        return
    }

    for (const id in cluster.workers) {
        cluster.workers[id].send({ event: 'outbound.flush_queue', domain })
    }
}

let gracefulInProgress = false

Server.gracefulRestart = () => {
    Server._graceful()
}

Server.stopListeners = () => {
    Server.loginfo('Shutting down listeners')
    for (const l of Server.listeners) {
        l.close()
    }
    Server.listeners = []
}

Server.performShutdown = () => {
    if (Server.cfg.main.gracefulShutdown) {
        return Server.gracefulShutdown()
    }
    Server.loginfo('Shutting down.')
    process.exit(0)
}

Server.gracefulShutdown = () => {
    Server.stopListeners()
    Server._graceful(() => {
        // log();
        Server.loginfo('Failed to shutdown naturally. Exiting.')
        process.exit(0)
    })
}

Server._graceful = async (shutdown) => {
    if (!Server.cluster && shutdown) {
        for (const module of ['outbound', 'cfreader', 'plugins']) {
            process.emit('message', { event: `${module}.shutdown` })
        }
        const t = scheduler.setTimeout(shutdown, Server.cfg.main.forceShutdownTimeout * 1000)
        return t.unref()
    }

    if (gracefulInProgress) {
        Server.lognotice('Restart currently in progress - ignoring request')
        return
    }

    gracefulInProgress = true
    // TODO: Make these configurable
    const disconnectTimeout = 30
    const exitTimeout = 30
    if (Server._clusterExitListenerInstalled) {
        cluster.off('exit', clusterExitListener)
        Server._clusterExitListenerInstalled = false
    }

    // we reload using eachLimit where limit = num_workers - 1
    // this kills all-but-one workers in parallel, leaving one running
    // for new connections, and then restarts that one last worker.

    const workerIds = Object.keys(cluster.workers)
    let limit = workerIds.length - 1
    if (limit < 2) limit = 1

    const todo = []

    for (const id of Object.keys(cluster.workers)) {
        todo.push(() => {
            return new Promise((resolve) => {
                Server.lognotice(`Killing worker: ${id}`)
                const worker = cluster.workers[id]
                for (const module of ['outbound', 'cfreader', 'plugins']) {
                    worker.send({ event: `${module}.shutdown` })
                }
                worker.disconnect()
                let disconnectReceived = false
                const disconnectTimer = scheduler.setTimeout(() => {
                    if (!disconnectReceived) {
                        Server.logcrit('Disconnect never received by worker. Killing.')
                        worker.kill()
                    }
                }, disconnectTimeout * 1000)

                worker.once('disconnect', () => {
                    scheduler.clearTimeout(disconnectTimer)
                    disconnectReceived = true
                    Server.lognotice('Disconnect complete')
                    let dead = false
                    const timer = scheduler.setTimeout(() => {
                        if (!dead) {
                            Server.logcrit(`Worker ${id} failed to shutdown. Killing.`)
                            worker.kill()
                        }
                    }, exitTimeout * 1000)
                    worker.once('exit', () => {
                        dead = true
                        scheduler.clearTimeout(timer)
                        if (shutdown) resolve()
                    })
                })
                if (!shutdown) {
                    const newWorker = cluster.fork()
                    newWorker.once('listening', () => {
                        Server.lognotice('Replacement worker online.')
                        newWorker.on('exit', (code, signal) => {
                            clusterExitListener(newWorker, code, signal)
                        })
                        resolve()
                    })
                }
            })
        })
    }

    while (todo.length) {
        // process batches of workers: invoke each queued thunk so we
        // actually await the worker shutdown promises (passing the bare
        // functions to Promise.all would resolve immediately).
        await Promise.all(todo.splice(0, limit).map((fn) => fn()))
    }

    if (shutdown) {
        Server.loginfo('Workers closed. Shutting down master process subsystems')
        for (const module of ['outbound', 'cfreader', 'plugins']) {
            process.emit('message', { event: `${module}.shutdown` })
        }
        const t2 = scheduler.setTimeout(shutdown, Server.cfg.main.forceShutdownTimeout * 1000)
        return t2.unref()
    }
    gracefulInProgress = false
    Server.lognotice(`Reload complete, workers: ${JSON.stringify(Object.keys(cluster.workers))}`)
}

Server.sendToMaster = (command, params) => {
    // console.log("Send to master: ", command);
    if (Server.cluster) {
        if (Server.cluster.isMaster) {
            Server.receiveAsMaster(command, params)
        } else {
            process.send({ cmd: command, params })
        }
    } else {
        Server.receiveAsMaster(command, params)
    }
}

Server.receiveAsMaster = (command, params) => {
    if (!Server[command]) {
        Server.logerror(`Invalid command: ${command}`)
        return
    }
    Server[command].apply(Server, params)
}

function messageHandler(worker, msg) {
    if (msg?.cmd) {
        Server.receiveAsMaster(msg.cmd, msg.params)
    }
}

Server.getListenAddrs = (cfg, port) => {
    if (!port) port = 25
    let listeners = []
    if (cfg?.listen) {
        listeners = cfg.listen.split(/\s*,\s*/)
        if (listeners[0] === '') listeners = []
        for (let i = 0; i < listeners.length; i++) {
            const ep = endpoint(listeners[i], port)
            if (ep instanceof Error) continue
            listeners[i] = ep.toString()
        }
    }
    if (cfg.port) {
        let host = cfg.listenHost
        if (!host) {
            host = '[::0]'
            Server.defaultHost = true
        }
        listeners.unshift(`${host}:${cfg.port}`)
    }
    if (listeners.length) return listeners

    Server.defaultHost = true
    listeners.push(`[::0]:${port}`)

    return listeners
}

Server.createServer = async (params = {}) => {
    const c = Server.cfg.main
    for (const key in params) {
        if (typeof params[key] === 'function') continue
        c[key] = params[key]
    }

    Server.notes = {}
    Server.plugins.server = Server
    await Server.plugins.loadPlugins()

    const inactivityTimeout = (c.inactivityTimeout || 300) * 1000

    if (!cluster || !c.nodes) {
        Server.daemonize(c)
        Server.setupSmtpListeners(Server.plugins, 'master', inactivityTimeout)
        return
    }

    // Cluster
    Server.cluster = cluster

    // Cluster Workers
    if (!cluster.isMaster) {
        Server.setupSmtpListeners(Server.plugins, 'child', inactivityTimeout)
        return
    } else {
        // console.log("Setting up message handler");
        cluster.on('message', messageHandler)
        Server._clusterMessageListenerInstalled = true
    }

    // Cluster Master
    // We fork workers in init_master_respond so that plugins
    // can put handlers on cluster events before they are emitted.
    Server.plugins.runHooks('init_master', Server)
}

Server.loadDefaultTlsConfig = (done) => {
    // this fn exists solely for testing
    if (Server.config.rootPath != tlsSocket.config.rootPath) {
        Server.loginfo(`resetting tls_config.config path to ${Server.config.rootPath}`)
        tlsSocket.config = tlsSocket.config.moduleConfig(path.dirname(Server.config.rootPath))
    }
    tlsSocket.getSocketOpts('*').then((opts) => {
        done(opts)
    })
}

Server.createSmtpsServer = (opts, onConnect) => {
    let server
    const socketTlsState = new Map()
    const proxyPrefix = Buffer.from('PROXY ')
    // Defensive cap while waiting for a PROXY v1 line before TLS starts.
    const proxyLineReadLimit = 512

    const tlsServer = tls.createServer(opts, (cleartext) => {
        const stateKey = socketTlsStateKey(cleartext)
        const smtpsState = socketTlsState.get(stateKey)
        if (smtpsState) cleartext.harakaSmtps = smtpsState
        socketTlsState.delete(stateKey)

        onConnect(cleartext)
    })

    function closeWithProxyError(socket, timer, msg) {
        scheduler.clearTimeout(timer)
        socket.removeAllListeners('data')
        socket.end(`421 ${msg}\r\n`, () => {
            socket.destroy()
        })
    }

    function socketTlsStateKey(socket) {
        return JSON.stringify([socket.remoteAddress, socket.remotePort, socket.localAddress, socket.localPort])
    }

    function startTls(socket, proxy, peerAllowed) {
        if (proxy || peerAllowed) {
            const smtpsState = { peerAllowed }
            if (proxy) {
                smtpsState.proxy = {
                    ...proxy,
                    proxyIp: netUtils.normalizeIp(socket.remoteAddress) || socket.remoteAddress,
                }
            }
            socketTlsState.set(socketTlsStateKey(socket), smtpsState)
        }

        tlsServer.emit('connection', socket)
    }

    tlsServer.on('tlsClientError', (err, cleartext) => {
        if (cleartext) socketTlsState.delete(socketTlsStateKey(cleartext))
        server.emit('tlsClientError', err, cleartext)
    })

    tlsServer.on('secureConnection', (cleartext) => {
        server.emit('secureConnection', cleartext)
    })

    function startsWithProxyPrefix(data) {
        if (!data.length) return true
        if (data.length > proxyPrefix.length) return data.subarray(0, proxyPrefix.length).equals(proxyPrefix)

        return proxyPrefix.subarray(0, data.length).equals(data)
    }

    function startTlsWithBuffer(socket, data, proxy, peerAllowed) {
        // Preserve bytes already read by the PROXY pre-parser, then hand the
        // paused socket to TLS before letting it read again.
        socket.pause()
        if (data?.length) socket.unshift(data)
        scheduler.setImmediate(() => {
            startTls(socket, proxy, peerAllowed)
            socket.resume()
        })
    }

    server = net.createServer((socket) => {
        const remoteIp = netUtils.normalizeIp(socket.remoteAddress) || socket.remoteAddress

        if (!netUtils.isHaproxyAllowed(remoteIp)) {
            startTls(socket)
            return
        }

        let currentData = null
        const proxyTimer = scheduler.setTimeout(() => {
            closeWithProxyError(socket, proxyTimer, 'PROXY timeout')
        }, 30 * 1000)

        function cleanup() {
            scheduler.clearTimeout(proxyTimer)
            // Stop flowing before removing the pre-parser listener so TLS bytes
            // cannot arrive between listener removal and TLS attachment.
            socket.pause()
            socket.removeListener('data', onData)
            socket.removeListener('close', cleanup)
            socket.removeListener('error', cleanup)
        }

        function onData(data) {
            currentData = currentData ? Buffer.concat([currentData, data]) : data

            if (!startsWithProxyPrefix(currentData)) {
                cleanup()
                startTlsWithBuffer(socket, currentData, null, true)
                return
            }

            const offset = currentData.indexOf(0x0a)
            if (offset === -1) {
                if (currentData.length > proxyLineReadLimit) {
                    closeWithProxyError(socket, proxyTimer, 'Invalid PROXY format')
                }
                return
            }
            if (offset > proxyLineReadLimit) {
                closeWithProxyError(socket, proxyTimer, 'Invalid PROXY format')
                return
            }

            cleanup()

            const proxy = netUtils.parseProxyLine(currentData.slice(0, offset + 1))
            if (!proxy) {
                closeWithProxyError(socket, proxyTimer, 'Invalid PROXY format')
                return
            }

            const rest = currentData.slice(offset + 1)
            startTlsWithBuffer(socket, rest, proxy, true)
        }

        socket.once('close', cleanup)
        socket.once('error', cleanup)
        socket.on('data', onData)
    })

    server.tlsServer = tlsServer

    return server
}

Server.getSmtpServer = async (ep, inactivityTimeout) => {
    let server

    function onConnect(client) {
        client.setTimeout(inactivityTimeout)
        const connection = conn.createConnection(client, server, Server.cfg)

        if (server.hasTls) {
            const cipher = client.getCipher()
            cipher.version = client.getProtocol() // replace min with actual

            connection.setTLS({
                cipher,
                verified: client.authorized,
                verifyError: client.authorizationError,
                peerCertificate: client.getPeerCertificate(),
            })
        }

        if (client.harakaSmtps?.proxy) connection.applyProxy(client.harakaSmtps.proxy)
    }

    if (ep.port === parseInt(Server.cfg.main.smtpsPort, 10)) {
        Server.loginfo('getting SocketOpts for SMTPS server')
        const opts = await tlsSocket.getSocketOpts('*')
        Server.loginfo(`Creating TLS server on ${ep}`)

        opts.rejectUnauthorized = tlsSocket.getRejectunauthorized(
            opts.rejectUnauthorized,
            ep.port,
            tlsSocket.cfg.main.requireAuthorized,
        )

        server = Server.connection.cfg.haproxy.enabled
            ? Server.createSmtpsServer(opts, onConnect)
            : tls.createServer(opts, onConnect)
        const tlsEventServer = server.tlsServer || server
        tlsSocket.addOCSP(tlsEventServer)
        server.hasTls = true
        server.runtime = Server
        tlsEventServer.on('resumeSession', (id, rsDone) => {
            Server.loginfo('client requested TLS resumeSession')
            rsDone(null, null)
        })
        Server.listeners.push(server)
        return server
    } else {
        server = tlsSocket.createServer(onConnect)
        server.hasTls = false
        server.runtime = Server
        await tlsSocket.getSocketOpts('*')
        Server.listeners.push(server)
        return server
    }
}

Server.setupSmtpListeners = async (plugins2, type, inactivityTimeout) => {
    const errors = []

    for (const [, ifObj] of Object.entries(os.networkInterfaces())) {
        for (const addr of ifObj) {
            if (addr.family === 'IPv6') {
                if (!Server.notes.IPv6) Server.notes.IPv6 = true
            } else if (addr.family === 'IPv4') {
                if (!Server.notes.IPv4) Server.notes.IPv4 = true
            } else {
                console.error(addr)
            }
        }
    }

    for (const listenAddress of Server.getListenAddrs(Server.cfg.main)) {
        const ep = endpoint(listenAddress, 25)

        if (ep instanceof Error) {
            Server.logerror(`Invalid "listen" format in smtp.ini: ${listenAddress}`)
            continue
        }

        const server = await Server.getSmtpServer(ep, inactivityTimeout)
        if (!server) continue

        server.notes = Server.notes
        server.runtime = Server
        if (Server.cluster) server.cluster = Server.cluster

        server
            .on('listening', function () {
                const addr = this.address()
                Server.lognotice(`Listening on ${endpoint(addr)}`)
            })
            .on('close', () => {
                Server.loginfo(`Listener ${ep} stopped`)
            })
            .on('error', (e) => {
                errors.push(e)
                Server.logerror(`Failed to setup listeners: ${e.message}`)
                if (e.code !== 'EAFNOSUPPORT') {
                    Server.logerror(e)
                    return
                }
                // Fallback from IPv6 to IPv4 if not supported
                // But only if we supplied the default of [::0]:25
                if (/^::0/.test(ep.host) && Server.defaultHost) {
                    server.listen(ep.port, '0.0.0.0', 0)
                    return
                }
                // Pass error to callback
                Server.logerror(e)
            })

        await ep.bind(server, { backlog: 0 })
    }

    if (errors.length) {
        for (const e of errors) {
            Server.logerror(`Failed to setup listeners: ${e.message}`)
        }
        return logger.dumpAndExit(-1)
    }
    Server.listening()
    plugins2.runHooks(`init${type[0].toUpperCase() + type.slice(1)}`, Server)
}

Server.setupHttpListeners = async () => {
    if (!Server.http?.cfg?.listen) return

    const listeners = Server.getListenAddrs(Server.http.cfg, 80)
    if (!listeners.length) return

    try {
        Server.http.express = require('express')
        Server.loginfo('express loaded at Server.http.express')
    } catch {
        Server.logerror('express failed to load. No http server. Install express with: npm install -g express')
        return
    }

    const app = Server.http.express()
    Server.http.app = app
    Server.loginfo('express app is at Server.http.app')

    for (const listenAddress of listeners) {
        const ep = endpoint(listenAddress, 80)
        if (ep instanceof Error) {
            Server.logerror(`Invalid format for listen in http.ini: ${listenAddress}`)
            continue
        }

        if (443 == ep.port) {
            const tlsOpts = { ...tlsSocket.certsByHost['*'] }
            tlsOpts.requestCert = false // not appropriate for HTTPS
            Server.http.server = httpsModule.createServer(tlsOpts, app)
        } else {
            Server.http.server = httpModule.createServer(app)
        }

        Server.listeners.push(Server.http.server)

        Server.http.server.on('listening', function () {
            Server.lognotice(`Listening on ${endpoint(this.address())}`)
        })

        Server.http.server.on('error', (e) => {
            Server.logerror(e)
        })

        await ep.bind(Server.http.server, { backlog: 0 })
    }

    Server.plugins.runHooks('init_http', Server)
    app.use(Server.http.express.static(Server.getHttpDocroot()))
    app.use(Server.handle404)
}

Server.initMasterRespond = async (retval, msg) => {
    if (!(retval === constants.ok || retval === constants.cont)) {
        Server.logerror(`init_master returned error${msg ? `: ${msg}` : ''}`)
        return logger.dumpAndExit(1)
    }

    const c = Server.cfg.main
    Server.ready = 1

    // Load the queue if we're just one process
    if (!(cluster && c.nodes)) {
        try {
            await outbound.initQueue()
        } catch {
            Server.logcrit('Loading queue failed. Shutting down.')
            return logger.dumpAndExit(1)
        }
        Server.setupHttpListeners()
        return
    }

    // Running under cluster, fork children here, so that
    // cluster events can be registered in init_master hooks.
    try {
        const pids = await outbound.scanQueuePids()
        Server.daemonize()
        // Fork workers
        const workers = c.nodes === 'cpus' ? os.cpus().length : c.nodes
        const newWorkers = []
        for (let i = 0; i < workers; i++) {
            newWorkers.push(cluster.fork({ clusterMasterPid: process.pid }))
        }
        for (let j = 0; j < pids.length; j++) {
            newWorkers[j % newWorkers.length].send({
                event: 'outbound.load_pid_queue',
                data: pids[j],
            })
        }
        cluster.on('online', (worker) => {
            Server.lognotice('worker started', {
                worker: worker.id,
                pid: worker.process.pid,
            })
        })
        cluster.on('listening', (worker, address) => {
            Server.lognotice(`worker ${worker.id} listening on ${endpoint(address)}`)
        })
        cluster.on('exit', clusterExitListener)
        Server._clusterExitListenerInstalled = true
    } catch {
        Server.logcrit('Scanning queue failed. Shutting down.')
        logger.dumpAndExit(1)
    }
}

function clusterExitListener(worker, code, signal) {
    if (signal) {
        Server.lognotice(`worker ${worker.id} killed by signal ${signal}`)
    } else if (code !== 0) {
        Server.lognotice(`worker ${worker.id} exited with error code: ${code}`)
    }
    if (signal || code !== 0) {
        // Restart worker
        const newWorker = cluster.fork({
            clusterMasterPid: process.pid,
        })
        newWorker.send({
            event: 'outbound.load_pid_queue',
            data: worker.process.pid,
        })
    }
}

Server.initChildRespond = (retval, msg) => {
    switch (retval) {
        case constants.ok:
        case constants.cont:
            Server.setupHttpListeners()
            return
    }

    const pid = Server.clusterMasterPid
    Server.logerror(`init_child returned error ${msg ? `: ${msg}` : ''}`)
    try {
        if (pid) {
            process.kill(pid)
            Server.logerror(`Killing master (pid=${pid})`)
        }
    } catch {
        Server.logerror('Terminating child')
    }
    logger.dumpAndExit(1)
}

Server.listening = () => {
    const c = Server.cfg.main

    // Drop privileges
    if (c.group) {
        Server.lognotice(`Switching from current gid: ${process.getgid()}`)
        process.setgid(c.group)
        Server.lognotice(`New gid: ${process.getgid()}`)
    }
    if (c.user) {
        Server.lognotice(`Switching from current uid: ${process.getuid()}`)
        process.setuid(c.user)
        Server.lognotice(`New uid: ${process.getuid()}`)
    }

    Server.ready = 1
}

Server.initHttpRespond = () => {
    Server.loginfo('init_http_respond')

    let WebSocketServer
    try {
        WebSocketServer = require('ws').Server
    } catch {
        Server.logerror(`unable to load ws.\n  did you: npm install -g ws?`)
        return
    }

    if (!WebSocketServer) {
        Server.logerror('ws failed to load')
        return
    }

    Server.http.wss = new WebSocketServer({ server: Server.http.server })
    Server.loginfo('Server.http.wss loaded')

    Server.plugins.runHooks('init_wss', Server)
}

Server.initWssRespond = () => {
    Server.loginfo('init_wss_respond')
}

Server.getHttpDocroot = () => {
    if (Server.http.cfg.docroot) return Server.http.cfg.docroot

    Server.http.cfg.docroot = path.join(Server.installRoot, 'http', 'html')
    Server.loginfo(`using html docroot: ${Server.http.cfg.docroot}`)
    return Server.http.cfg.docroot
}

Server.handle404 = (req, res) => {
    // abandon all hope, serve up a 404
    const docroot = Server.getHttpDocroot()

    // respond with html page
    if (req.accepts('html')) {
        res.status(404).sendFile('404.html', { root: docroot })
        return
    }

    // respond with json
    if (req.accepts('json')) {
        res.status(404).send({ err: 'Not found' })
        return
    }

    res.status(404).send('Not found!')
}

Server.start = async (params = {}) => {
    if (!Server._configLoaded) Server.loadConfig()
    Server.plugins.start?.()
    outbound.start?.()
    await Server.createServer(params)
    return Server
}

Server.close = async () => {
    const listeners = Server.listeners.splice(0)
    await Promise.all(
        listeners.map(
            (listener) =>
                new Promise((resolve) => {
                    if (!listener?.listening) return resolve()
                    listener.close(() => resolve())
                }),
        ),
    )
    if (Server._clusterMessageListenerInstalled) {
        cluster.off('message', messageHandler)
        Server._clusterMessageListenerInstalled = false
    }
    if (Server._clusterExitListenerInstalled) {
        cluster.off('exit', clusterExitListener)
        Server._clusterExitListenerInstalled = false
    }
    Server.plugins.close?.()
    outbound.close?.()
    tlsSocket.close?.()
}

return Server
}

const Server = createServer({ compatibilityFacade: true })
export default Server
