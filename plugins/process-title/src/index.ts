import outbound from '@tarakamail/core/outbound'

// process_title


function setupInterval(title, server) {
    // Set up a timer to update title
    return setInterval(() => {
        // Connections per second
        const avCps = Math.round((server.notes.ptConnections / process.uptime()) * 100) / 100
        const cps = server.notes.ptConnections - server.notes.ptCpsDiff
        if (cps > server.notes.ptCpsMax) server.notes.ptCpsMax = cps
        server.notes.ptCpsDiff = server.notes.ptConnections
        // Recipients per second
        const avRps = Math.round((server.notes.ptRecipients / process.uptime()) * 100) / 100
        const rps = server.notes.ptRecipients - server.notes.ptRpsDiff
        if (rps > server.notes.ptRpsMax) server.notes.ptRpsMax = rps
        server.notes.ptRpsDiff = server.notes.ptRecipients
        // Recipients per message
        const rpm = Math.round((server.notes.ptRecipients / server.notes.ptMessages) * 100) / 100 || 0
        // Messages per second
        const avMps = Math.round((server.notes.ptMessages / process.uptime()) * 100) / 100
        const mps = server.notes.ptMessages - server.notes.ptMpsDiff
        if (mps > server.notes.ptMpsMax) server.notes.ptMpsMax = mps
        server.notes.ptMpsDiff = server.notes.ptMessages
        // Messages per connection
        const mpc = Math.round((server.notes.ptMessages / server.notes.ptConnections) * 100) / 100 || 0

        const out = server.notes.ptOutStats || outbound.getStats()
        if (/\(worker\)/.test(title)) {
            process.send({ event: 'process_title.outbound_stats', data: out })
        }
        // Update title
        let newTitle = `${title} cn=${server.notes.ptConnections} cc=${server.notes.ptConcurrent} cps=${cps}/${avCps}/${server.notes.ptCpsMax} rcpts=${server.notes.ptRecipients}/${rpm} rps=${rps}/${avRps}/${server.notes.ptRpsMax} msgs=${server.notes.ptMessages}/${mpc} mps=${mps}/${avMps}/${server.notes.ptMpsMax} out=${out} `
        if (/\(master\)/.test(title)) {
            newTitle += `respawn=${server.notes.ptChildExits} `
        }
        process.title = newTitle
    }, 1000)
}

export function hookInitMaster (next, server) {
    server.notes.ptConnections = 0
    server.notes.ptConcurrent = 0
    server.notes.ptCpsDiff = 0
    server.notes.ptCpsMax = 0
    server.notes.ptRecipients = 0
    server.notes.ptRpsDiff = 0
    server.notes.ptRpsMax = 0
    server.notes.ptMessages = 0
    server.notes.ptMpsDiff = 0
    server.notes.ptMpsMax = 0
    server.notes.ptChildExits = 0
    let title = 'Haraka'
    if (server.cluster) {
        title = 'Haraka (master)'
        process.title = title
        server.notes.ptConcurrentCluster = {}
        server.notes.ptNewOutStats = [0, 0, 0, 0]
        const { cluster } = server
        const recvMsg = (msg) => {
            let count
            switch (msg.event) {
                case 'process_title.connect':
                    server.notes.ptConnections++
                    server.notes.ptConcurrentCluster[msg.wid]++
                    count = 0
                    for (const id of Object.keys(server.notes.ptConcurrentCluster)) {
                        count += server.notes.ptConcurrentCluster[id]
                    }
                    server.notes.ptConcurrent = count
                    break
                case 'process_title.disconnect':
                    server.notes.ptConcurrentCluster[msg.wid]--
                    count = 0
                    for (const id of Object.keys(server.notes.ptConcurrentCluster)) {
                        count += server.notes.ptConcurrentCluster[id]
                    }
                    server.notes.ptConcurrent = count
                    break
                case 'process_title.recipient':
                    server.notes.ptRecipients++
                    break
                case 'process_title.message':
                    server.notes.ptMessages++
                    break
                case 'process_title.outbound_stats': {
                    const outStats = msg.data.split('/')
                    for (let i = 0; i < outStats.length; i++) {
                        server.notes.ptNewOutStats[i] += parseInt(outStats[i], 10)
                    }
                    server.notes.ptNewOutStats[3]++
                    // Check if we got all results back yet
                    if (server.notes.ptNewOutStats[3] === Object.keys(cluster.workers).length) {
                        server.notes.ptOutStats = server.notes.ptNewOutStats.slice(0, 3).join('/')
                        server.notes.ptNewOutStats = [0, 0, 0, 0]
                    }
                }
                // fall through
                default:
                // Unknown message
            }
        }
        // Register any new workers
        cluster.on('fork', (worker) => {
            server.notes.ptConcurrentCluster[worker.id] = 0
            cluster.workers[worker.id].on('message', recvMsg)
        })
        cluster.on('exit', (worker) => {
            delete server.notes.ptConcurrentCluster[worker.id]
            // Update concurrency
            let count = 0
            for (const id of Object.keys(server.notes.ptConcurrentCluster)) {
                count += server.notes.ptConcurrentCluster[id]
            }
            server.notes.ptConcurrent = count
            server.notes.ptChildExits++
        })
    }
    this._interval = setupInterval(title, server)
    next()
}

export function hookInitChild (next, server) {
    server.notes.ptConnections = 0
    server.notes.ptConcurrent = 0
    server.notes.ptCpsDiff = 0
    server.notes.ptCpsMax = 0
    server.notes.ptRecipients = 0
    server.notes.ptRpsDiff = 0
    server.notes.ptRpsMax = 0
    server.notes.ptMessages = 0
    server.notes.ptMpsDiff = 0
    server.notes.ptMpsMax = 0
    process.title = 'Haraka (worker)'
    this._interval = setupInterval(process.title, server)
    next()
}

export function shutdown () {
    this.logdebug(`Shutting down interval: ${this._interval}`)
    clearInterval(this._interval)
}

export const hookConnectInit = (next, connection) => {
    const { server } = connection
    connection.notes.ptConnectRun = true
    if (server.cluster) {
        const { worker } = server.cluster
        worker.send({ event: 'process_title.connect', wid: worker.id })
    }
    server.notes.ptConnections++
    server.notes.ptConcurrent++
    next()
}

export const hookDisconnect = (next, connection) => {
    const { server } = connection
    // Check that the hook above ran
    // It might not if the disconnection is immediate
    // echo "QUIT" | nc localhost 25
    // will exhibit this behaviour.
    let worker
    if (!connection.notes.ptConnectRun) {
        if (server.cluster) {
            worker = server.cluster.worker
            worker.send({ event: 'process_title.connect', wid: worker.id })
        }
        server.notes.ptConnections++
        server.notes.ptConcurrent++
    }
    if (server.cluster) {
        worker = server.cluster.worker
        worker.send({ event: 'process_title.disconnect', wid: worker.id })
    }
    server.notes.ptConcurrent--
    next()
}

export const hookRcpt = (next, connection) => {
    const { server } = connection
    if (server.cluster) {
        const { worker } = server.cluster
        worker.send({ event: 'process_title.recipient' })
    }
    server.notes.ptRecipients++
    next()
}

export const hookData = (next, connection) => {
    const { server } = connection
    if (server.cluster) {
        const { worker } = server.cluster
        worker.send({ event: 'process_title.message' })
    }
    server.notes.ptMessages++
    next()
}

const plugin = { hookConnectInit, hookData, hookDisconnect, hookInitChild, hookInitMaster, hookRcpt, shutdown }
export default plugin
