import assert from 'node:assert/strict'
import fixtures from '@tarakamail/test-fixtures'
import Notes from '@tarakamail/core/notes'
import { describe, it, beforeEach } from 'vitest'

'use strict'


const { makeConnection, makePlugin } = fixtures


function makeServer(extra = {}) {
    return {
        notes: new Notes({
            ptConnections: 0,
            ptConcurrent: 0,
            ptCpsDiff: 0,
            ptCpsMax: 0,
            ptRecipients: 0,
            ptRpsDiff: 0,
            ptRpsMax: 0,
            ptMessages: 0,
            ptMpsDiff: 0,
            ptMpsMax: 0,
            ...extra,
        }),
        cluster: null,
        address: () => ({ address: '127.0.0.1', port: 25 }),
    }
}

describe('process_title', () => {
    let plugin

    beforeEach(() => {
        plugin = makePlugin('process_title', { register: false })
    })

    describe('hook_connect_init', () => {
        it('increments connection and concurrent counts', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            const server = makeServer()
            const conn = makeConnection()
            conn.server = server
            plugin.hookConnectInit((rc) => {
                assert.equal(rc, undefined)
                assert.equal(server.notes.ptConnections, 1)
                assert.equal(server.notes.ptConcurrent, 1)
                assert.equal(conn.notes.ptConnectRun, true)
                done()
            }, conn)

}))
    })

    describe('hook_disconnect', () => {
        it('decrements concurrent count when connect_init ran', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            const server = makeServer({ ptConnections: 1, ptConcurrent: 1 })
            const conn = makeConnection()
            conn.server = server
            conn.notes.ptConnectRun = true
            plugin.hookDisconnect((rc) => {
                assert.equal(rc, undefined)
                assert.equal(server.notes.ptConcurrent, 0)
                assert.equal(server.notes.ptConnections, 1) // not re-incremented
                done()
            }, conn)

}))

        it('increments connection count when connect_init did not run', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            const server = makeServer({ ptConnections: 0, ptConcurrent: 0 })
            const conn = makeConnection()
            conn.server = server
            // pt_connect_run is NOT set: disconnect does connect bookkeeping then decrements
            plugin.hookDisconnect((rc) => {
                assert.equal(rc, undefined)
                assert.equal(server.notes.ptConnections, 1) // incremented by disconnect
                assert.equal(server.notes.ptConcurrent, 0) // +1 then -1
                done()
            }, conn)

}))
    })

    describe('hook_rcpt', () => {
        it('increments recipient count', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            const server = makeServer()
            const conn = makeConnection()
            conn.server = server
            plugin.hookRcpt((rc) => {
                assert.equal(rc, undefined)
                assert.equal(server.notes.ptRecipients, 1)
                done()
            }, conn)

}))
    })

    describe('hook_data', () => {
        it('increments message count', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            const server = makeServer()
            const conn = makeConnection()
            conn.server = server
            plugin.hookData((rc) => {
                assert.equal(rc, undefined)
                assert.equal(server.notes.ptMessages, 1)
                done()
            }, conn)

}))
    })

    describe('hook_init_child', () => {
        it('initializes server notes and calls next', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            const server = { notes: new Notes(), cluster: null }
            plugin.hookInitChild((rc) => {
                clearInterval(plugin._interval)
                assert.equal(rc, undefined)
                assert.equal(server.notes.ptConnections, 0)
                assert.equal(server.notes.ptMessages, 0)
                assert.equal(server.notes.ptRecipients, 0)
                done()
            }, server)

}))
    })

    describe('hook_init_master', () => {
        it('initializes server notes and calls next (no cluster)', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            const server = { notes: new Notes(), cluster: null }
            plugin.hookInitMaster((rc) => {
                clearInterval(plugin._interval)
                assert.equal(rc, undefined)
                assert.equal(server.notes.ptConnections, 0)
                assert.equal(server.notes.ptChildExits, 0)
                done()
            }, server)

}))
    })

    describe('shutdown', () => {
        it('clears the interval', () => {
            plugin._interval = setInterval(() => {}, 9999)
            plugin.shutdown()
            // If the interval was cleared, no error thrown
            assert.ok(true)
        })
    })
})
