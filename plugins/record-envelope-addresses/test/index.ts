import assert from 'node:assert'
import { describe, it, beforeEach } from 'vitest'
import { callMail, callRcpt, makeConnection, makePlugin } from '@tarakamail/test-fixtures'

const state = {}
'use strict'


const _set_up = () => {
    state.plugin = makePlugin('record_envelope_addresses')
    state.connection = makeConnection({ withTxn: true })
}

describe('record_envelope_addresses', () => {
    beforeEach(_set_up)

    describe('hook_mail', () => {
        it('adds X-Envelope-From header from MAIL FROM address', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            callMail(state.plugin, state.connection, 'sender@example.com').then(() => {
                const vals = state.connection.transaction.header.get_all('X-Envelope-From')
                assert.equal(vals.length, 1, 'header was added')
                assert.equal(vals[0], 'sender@example.com')
                done()
            })

}))

        it('does not throw when connection has no transaction', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            state.connection.transaction = null
            callMail(state.plugin, state.connection, 'sender@example.com').then(() => {
                assert.ok(true, 'next was called without error')
                done()
            })

}))
    })

    describe('hook_rcpt', () => {
        it('adds X-Envelope-To header from RCPT TO address', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            callRcpt(state.plugin, state.connection, 'rcpt@example.com').then(() => {
                const vals = state.connection.transaction.header.get_all('X-Envelope-To')
                assert.equal(vals.length, 1, 'header was added')
                assert.equal(vals[0], 'rcpt@example.com')
                done()
            })

}))

        it('adds X-Envelope-To header for each recipient', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            Promise.all([
                callRcpt(state.plugin, state.connection, 'one@example.com'),
                callRcpt(state.plugin, state.connection, 'two@example.com'),
            ]).then(() => {
                const vals = state.connection.transaction.header.get_all('X-Envelope-To')
                assert.equal(vals.length, 2, 'two headers added')
                assert.equal(vals[0], 'one@example.com')
                assert.equal(vals[1], 'two@example.com')
                done()
            })

}))

        it('does not throw when connection has no transaction', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            state.connection.transaction = null
            callRcpt(state.plugin, state.connection, 'rcpt@example.com').then(() => {
                assert.ok(true, 'next was called without error')
                done()
            })

}))
    })
})
