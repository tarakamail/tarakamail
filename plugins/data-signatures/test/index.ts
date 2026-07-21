import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/constants'
import assert from 'node:assert/strict'
import { describe, it, beforeEach } from 'vitest'
import { makeConnection, makePlugin } from '@tarakamail/test-fixtures'
import constants from '@tarakamail/constants'

'use strict'
describe('data.signatures', () => {
    let plugin

    beforeEach(() => {
        plugin = makePlugin('data.signatures', { register: false })
    })

    describe('hook_data', () => {
        it('enables body parsing', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            const conn = makeConnection({ withTxn: true })
            conn.transaction.parse_body = false
            plugin.hook_data((rc) => {
                assert.equal(rc, undefined)
                assert.equal(conn.transaction.parse_body, true)
                done()
            }, conn)

}))

        it('calls next when there is no transaction', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            const conn = makeConnection()
            conn.transaction = null
            plugin.hook_data((rc) => {
                assert.equal(rc, undefined)
                done()
            }, conn)

}))
    })

    describe('hook_data_post', () => {
        it('calls next when there is no transaction', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            const conn = makeConnection()
            conn.transaction = null
            plugin.hook_data_post((rc) => {
                assert.equal(rc, undefined)
                done()
            }, conn)

}))

        it('calls next when signature list is empty', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            plugin.config.get = (name, type) => (type === 'list' ? [] : {})
            const conn = makeConnection({ withTxn: true })
            conn.transaction.body = { bodytext: 'This is some email body text', children: [] }
            plugin.hook_data_post((rc) => {
                assert.equal(rc, undefined)
                done()
            }, conn)

}))

        it('denies when body matches a signature', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            plugin.config.get = (name, type) => (type === 'list' ? ['spam_signature_text'] : {})
            const conn = makeConnection({ withTxn: true })
            conn.transaction.body = { bodytext: 'Buy cheap meds! spam_signature_text here', children: [] }
            plugin.hook_data_post((rc, msg) => {
                assert.equal(rc, DENY)
                assert.ok(msg.includes('spam'))
                done()
            }, conn)

}))

        it('calls next when body does not match any signature', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            plugin.config.get = (name, type) => (type === 'list' ? ['bad_pattern'] : {})
            const conn = makeConnection({ withTxn: true })
            conn.transaction.body = { bodytext: 'Totally normal email body', children: [] }
            plugin.hook_data_post((rc) => {
                assert.equal(rc, undefined)
                done()
            }, conn)

}))

        it('denies when a child body part matches a signature', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            plugin.config.get = (name, type) => (type === 'list' ? ['spam_in_child'] : {})
            const conn = makeConnection({ withTxn: true })
            conn.transaction.body = {
                bodytext: 'clean parent text',
                children: [{ bodytext: 'spam_in_child content here', children: [] }],
            }
            plugin.hook_data_post((rc) => {
                assert.equal(rc, DENY)
                done()
            }, conn)

}))

        it('calls next when multiple signatures do not match', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            plugin.config.get = (name, type) => (type === 'list' ? ['sig_one', 'sig_two', 'sig_three'] : {})
            const conn = makeConnection({ withTxn: true })
            conn.transaction.body = { bodytext: 'No matching signatures here at all', children: [] }
            plugin.hook_data_post((rc) => {
                assert.equal(rc, undefined)
                done()
            }, conn)

}))

        it('matches the first of multiple signatures', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            plugin.config.get = (name, type) => (type === 'list' ? ['no_match', 'buy_cheap_pills'] : {})
            const conn = makeConnection({ withTxn: true })
            conn.transaction.body = { bodytext: 'This message has buy_cheap_pills for you', children: [] }
            plugin.hook_data_post((rc) => {
                assert.equal(rc, DENY)
                done()
            }, conn)

}))
    })
})
