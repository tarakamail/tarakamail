import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'
import assert from 'node:assert'
import mockOutbound from '@tarakamail/outbound'
import { describe, it, beforeEach, beforeAll } from 'vitest'
import { makeConnection, makePlugin } from '@tarakamail/test-fixtures'
import constants from '@tarakamail/core/constants'

'use strict'


beforeAll(() => {
})

function buildConnection(opts = {}) {
    // The plugin delivers via connection.server.outbound.sendTransEmail, so
    // the fixture server must carry the mock outbound for the hook to fire.
    const conn = makeConnection({ withTxn: true, server: { outbound: mockOutbound } })
    if (opts.relaying !== undefined) conn.relaying = opts.relaying
    return conn
}

describe('queue/deliver', () => {
    describe('hook_queue_outbound', () => {
        let plugin, conn

        beforeEach(() => {
            plugin = makePlugin('queue/deliver')
            mockOutbound.sendTransEmail = () => {}
        })

        it('calls next() when connection is not relaying', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            conn = buildConnection({ relaying: false })
            plugin.hookQueueOutbound((rc) => {
                assert.equal(rc, undefined)
                done()
            }, conn)

}))

        it('calls next() when connection is undefined', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            plugin.hookQueueOutbound((rc) => {
                assert.equal(rc, undefined)
                done()
            }, undefined)

}))

        it('calls outbound.send_trans_email when relaying is true', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            conn = buildConnection({ relaying: true })
            mockOutbound.sendTransEmail = (txn, next) => {
                assert.equal(txn, conn.transaction)
                next(OK)
            }
            plugin.hookQueueOutbound((rc) => {
                assert.equal(rc, OK)
                done()
            }, conn)

}))

        it('passes transaction to outbound.send_trans_email', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            conn = buildConnection({ relaying: true })
            let capturedTxn
            mockOutbound.sendTransEmail = (txn, next) => {
                capturedTxn = txn
                next(OK)
            }
            plugin.hookQueueOutbound(() => {
                assert.equal(capturedTxn, conn.transaction)
                done()
            }, conn)

}))
    })
})
