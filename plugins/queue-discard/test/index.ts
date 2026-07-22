import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'
import assert from 'node:assert'
import { describe, it, beforeEach, beforeAll } from 'vitest'
import { makeConnection, makePlugin } from '@tarakamail/test-fixtures'
import constants from '@tarakamail/core/constants'

'use strict'



describe('queue/discard', () => {
    describe('discard hook', () => {
        let plugin, conn

        beforeEach(() => {
            plugin = makePlugin('queue/discard')
            conn = makeConnection({ withTxn: true })
        })

        it('calls next() when queue.wants is set to another plugin', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            conn.transaction.notes.set('queue.wants', 'smtp_forward')
            plugin.discard((rc) => {
                assert.equal(rc, undefined)
                done()
            }, conn)

}))

        it('calls next(OK) when connection.notes.discard is set', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            conn.notes.discard = true
            plugin.discard((rc) => {
                assert.equal(rc, OK)
                done()
            }, conn)

}))

        it('calls next(OK) when txn.notes.discard is set', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            conn.transaction.notes.discard = true
            plugin.discard((rc) => {
                assert.equal(rc, OK)
                done()
            }, conn)

}))

        it('calls next(OK) when queue.wants is discard', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            conn.transaction.notes.set('queue.wants', 'discard')
            plugin.discard((rc) => {
                assert.equal(rc, OK)
                done()
            }, conn)

}))

        it('calls next(OK) when allowDiscard is enabled explicitly', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            plugin.allowDiscard = true
            plugin.discard((rc) => {
                assert.equal(rc, OK)
                done()
            }, conn)

}))

        it('calls next() (pass-through) when no discard conditions are met', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            plugin.discard((rc) => {
                assert.equal(rc, undefined)
                done()
            }, conn)

}))

        it('queue.wants=discard takes priority over other queue wants', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            // Once queue.wants is set, it's compared against 'discard'; since it equals 'discard', discard runs
            conn.transaction.notes.set('queue.wants', 'discard')
            plugin.discard((rc) => {
                assert.equal(rc, OK)
                done()
            }, conn)

}))
    })
})
