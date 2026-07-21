import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/constants'
import assert from 'node:assert'
import mockOutbound from '@tarakamail/core/outbound'
import { describe, it, beforeEach, beforeAll } from 'vitest'
import { makeConnection, makePlugin } from '@tarakamail/test-fixtures'
import constants from '@tarakamail/constants'

'use strict'


beforeAll(() => {
})

function buildConnection(opts = {}) {
    const conn = makeConnection({ withTxn: true })
    if (opts.relaying !== undefined) conn.relaying = opts.relaying
    return conn
}

describe('queue/deliver', () => {
    describe('hook_queue_outbound', () => {
        let plugin, conn

        beforeEach(() => {
            plugin = makePlugin('queue/deliver')
            mockOutbound.send_trans_email = () => {}
        })

        it('calls next() when connection is not relaying', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            conn = buildConnection({ relaying: false })
            plugin.hook_queue_outbound((rc) => {
                assert.equal(rc, undefined)
                done()
            }, conn)

}))

        it('calls next() when connection is undefined', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            plugin.hook_queue_outbound((rc) => {
                assert.equal(rc, undefined)
                done()
            }, undefined)

}))

        it('calls outbound.send_trans_email when relaying is true', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            conn = buildConnection({ relaying: true })
            mockOutbound.send_trans_email = (txn, next) => {
                assert.equal(txn, conn.transaction)
                next(OK)
            }
            plugin.hook_queue_outbound((rc) => {
                assert.equal(rc, OK)
                done()
            }, conn)

}))

        it('passes transaction to outbound.send_trans_email', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            conn = buildConnection({ relaying: true })
            let capturedTxn
            mockOutbound.send_trans_email = (txn, next) => {
                capturedTxn = txn
                next(OK)
            }
            plugin.hook_queue_outbound(() => {
                assert.equal(capturedTxn, conn.transaction)
                done()
            }, conn)

}))
    })
})
