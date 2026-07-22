import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/constants'

import fs from 'node:fs'
import path from 'node:path'
import outbound from '@tarakamail/core/outbound'
import outboundQueue from '@tarakamail/core/outbound/queue'

'use strict'
/* global server */


export function register () {
    this.outbound = outbound
    this.queueDir = outboundQueue.queueDir
}

export const hookCapabilities = (next, connection) => {
    if (connection.remote.isLocal) {
        connection.capabilities.push('STATUS')
    }

    next()
}

export function hookUnrecognizedCommand (next, connection, params) {
    if (params[0] !== 'STATUS') return next()
    if (!connection.remote.isLocal) return next(DENY, 'STATUS not allowed remotely')

    this.run(params[1], (err, result) => {
        if (err) return next(DENY, err.message)

        connection.respond(211, result ? JSON.stringify(result) : 'null', () => next(OK))
    })
}

export function run (cmd, cb) {
    if (this.server.cluster && !/^QUEUE LIST/.test(cmd)) {
        this.callMaster(cmd, cb)
    } else {
        this.commandAction(cmd, cb)
    }
}

export function commandAction (cmd, cb) {
    const params = cmd.split(' ')

    switch (params.shift()) {
        case 'POOL':
            return this.poolAction(params, cb)
        case 'QUEUE':
            return this.queueAction(params, cb)
        default:
            cb('unknown STATUS command')
    }
}

export function poolAction (params, cb) {
    switch (params.shift()) {
        case 'LIST':
            return this.poolList(cb)
        default:
            cb('unknown POOL command')
    }
}

export function queueAction (params, cb) {
    switch (params.shift()) {
        case 'LIST':
            return this.queueList(cb)
        case 'STATS':
            return this.queueStats(cb)
        case 'INSPECT':
            return this.queueInspect(cb)
        case 'DISCARD':
            return this.queueDiscard(params.shift(), cb)
        case 'PUSH':
            return this.queuePush(params.shift(), cb)
        default:
            cb('unknown QUEUE command')
    }
}

export function poolList (cb) {
    const result = {}

    if (this.server.notes.pool) {
        for (const name of Object.keys(this.server.notes.pool)) {
            const instance = this.server.notes.pool[name]

            result[name] = {
                inUse: instance.inUseObjectsCount(),
                size: instance.getPoolSize(),
            }
        }
    }

    cb(null, result)
}

export async function queueList (cb) {
    try {
        const qlist = await this.outbound.listQueue()
        const result = []

        for (const todo of qlist) {
            result.push({
                file: todo.file,
                uuid: todo.uuid,
                queueTime: todo.queueTime,
                domain: todo.domain,
                from: todo.mailFrom.toString(),
                to: todo.rcptTo.map((r) => r.toString()),
            })
        }

        cb(null, result)
    } catch (err) {
        cb(err)
    }
}

export function queueStats (cb) {
    cb(null, this.outbound.getStats())
}

export function queueInspect (cb) {
    const deliveryQueueItems = this.outbound.deliveryQueue.tasks
    const failQueueItems = this.outbound.tempFailQueue.queue

    cb(null, {
        deliveryQueue: deliveryQueueItems.map((hmail) => ({
            id: hmail.file,
        })),
        tempFailQueue: failQueueItems.map((tqtimer) => ({
            id: tqtimer.id,
            fireTime: tqtimer.fireTime,
        })),
    })
}

export function queueDiscard (file, cb) {
    try {
        this.outbound.tempFailQueue.discard(file)
    } catch {
        // ignore not found error
    }

    fs.unlink(path.join(this.queueDir || '', file), () => {
        cb(null, 'OK')
    })
}

export function queuePush (file, cb) {
    const { queue } = this.outbound.tempFailQueue

    for (let i = 0; i < queue.length; i++) {
        if (queue[i].id !== file) continue

        const item = queue.splice(i, 1)[0]
        item.cb()

        break
    }

    cb(null, 'OK')
}

// cluster IPC

export function hookInitMaster (next) {
    const plugin = this

    if (!this.server.cluster) return next()

    function messageHandler(sender, msg) {
        if (msg.event !== 'status.request') return

        plugin.callWorkers(msg, (response) => {
            const valid = response.filter((el) => el != null)
            msg.result = plugin.mergeWorkerResponses(msg.params, valid)
            msg.event = 'status.result'
            sender.send(msg)
        })
    }

    this.server.cluster.on('message', messageHandler)
    next()
}

export function hookInitChild (next) {
    const self = this

    function messageHandler(msg) {
        if (msg.event !== 'status.request') return

        self.commandAction(msg.params, (err, result) => {
            msg.event = 'status.response'
            msg.result = result
            process.send(msg)
        })
    }

    process.on('message', messageHandler)
    next()
}

export const callMaster = (cmd, cb) => {
    function messageHandler(msg) {
        if (msg.event !== 'status.result') return

        process.removeListener('message', messageHandler)
        cb(null, msg.result)
    }

    process.on('message', messageHandler)
    process.send({ event: 'status.request', params: cmd })
}

export function callWorkers (cmd, cb) {
    Promise.allSettled(Object.values(this.server.cluster.workers).map((w) => this.callWorker(w, cmd))).then((r) => {
        cb(r.filter((s) => s.status === 'fulfilled').map((s) => s.value))
    })
}

// Merge per-worker responses into a single result matching non-cluster output shape.
export const mergeWorkerResponses = (params, results) => {
    const cmd = params.trim().split(/\s+/).slice(0, 2).join(' ').toUpperCase()

    switch (cmd) {
        case 'POOL LIST': {
            return Object.assign({}, ...results)
        }
        case 'QUEUE INSPECT': {
            const merged = { deliveryQueue: [], tempFailQueue: [] }
            for (const r of results) {
                if (!r) continue
                if (Array.isArray(r.deliveryQueue)) merged.deliveryQueue.push(...r.deliveryQueue)
                if (Array.isArray(r.tempFailQueue)) merged.tempFailQueue.push(...r.tempFailQueue)
            }
            return merged
        }
        case 'QUEUE STATS': {
            const totals = [0, 0, 0]
            for (const r of results) {
                if (!r) continue
                const parts = String(r).split('/')
                for (let i = 0; i < 3; i++) totals[i] += parseInt(parts[i] ?? 0, 10)
            }
            return totals.join('/')
        }
        default:
            return results
    }
}

// sends command to worker and then wait for response or timeout
export function callWorker (worker, cmd) {
    const plugin = this
    return new Promise((resolve) => {
        let timeout

        function messageHandler(sender, msg) {
            if (sender.id !== worker.id) return
            if (msg.event !== 'status.response') return

            clearTimeout(timeout)
            plugin.server.cluster.removeListener('message', messageHandler)

            resolve(msg.result)
        }

        timeout = setTimeout(() => {
            plugin.server.cluster.removeListener('message', messageHandler)
            resolve()
        }, 1000)

        plugin.server.cluster.on('message', messageHandler)
        worker.send(cmd)
    })
}

const plugin = { callMaster, callWorker, callWorkers, commandAction, hookCapabilities, hookInitChild, hookInitMaster, hookUnrecognizedCommand, mergeWorkerResponses, poolAction, poolList, queueAction, queueDiscard, queueInspect, queueList, queuePush, queueStats, register, run }
export default plugin
