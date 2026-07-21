import assert from 'node:assert/strict'
import { describe, it, beforeEach } from 'vitest'
import { makeConnection, makePlugin } from '@tarakamail/test-fixtures'

'use strict'


describe('tarpit', () => {
    let plugin

    beforeEach(() => {
        plugin = makePlugin('tarpit', { register: false })
        plugin.config.get = () => ({ main: {} })
    })

    describe('register', () => {
        it('registers tarpit on all default hooks', () => {
            const registered = []
            plugin.register_hook = (hook) => registered.push(hook)
            plugin.register()
            assert.ok(registered.includes('connect'))
            assert.ok(registered.includes('ehlo'))
            assert.ok(registered.includes('mail'))
            assert.ok(registered.includes('rcpt'))
            assert.ok(registered.includes('data'))
            assert.ok(registered.includes('queue'))
            assert.ok(registered.includes('quit'))
        })

        it('registers only configured hooks when hooks_to_delay is set', () => {
            plugin.config.get = () => ({ main: { hooks_to_delay: 'ehlo, mail' } })
            const registered = []
            plugin.register_hook = (hook) => registered.push(hook)
            plugin.register()
            assert.deepEqual(registered, ['ehlo', 'mail'])
        })
    })

    describe('tarpit', () => {
        let conn

        beforeEach(() => {
            conn = makeConnection({ withTxn: true })
        })

        it('calls next immediately when no transaction', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            conn.transaction = null
            plugin.tarpit((rc) => {
                assert.equal(rc, undefined)
                done()
            }, conn)

}))

        it('calls next immediately when no tarpit delay set', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            // No tarpit note on connection or transaction
            plugin.tarpit((rc) => {
                assert.equal(rc, undefined)
                done()
            }, conn)

}))

        it('calls next immediately when connection.notes.tarpit is 0', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            conn.notes.tarpit = 0
            plugin.tarpit((rc) => {
                assert.equal(rc, undefined)
                done()
            }, conn)

}))

        it('delays and calls next when connection.notes.tarpit is set', { timeout: 3000 }, () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            conn.notes.tarpit = 0.1
            const start = Date.now()
            plugin.tarpit((rc) => {
                assert.equal(rc, undefined)
                assert.ok(Date.now() - start >= 90, 'should have waited ~100ms')
                done()
            }, conn)

}))

        it('uses transaction.notes.tarpit when connection note is absent', { timeout: 3000 }, () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            conn.transaction.notes.tarpit = 0.1
            const start = Date.now()
            plugin.tarpit((rc) => {
                assert.equal(rc, undefined)
                assert.ok(Date.now() - start >= 90)
                done()
            }, conn)

}))
    })
})
