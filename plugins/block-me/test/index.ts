import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/constants'
import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import { describe, it, beforeEach, afterAll } from 'vitest'
import { makeConnection, makePlugin } from '@tarakamail/test-fixtures'
import constants from '@tarakamail/constants'
const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

'use strict'
// block_me appends to <config>/mail_from.blocklist when a sender is blocked;
// remove the artifact the 'sets block_me note' test produces.
afterAll(() => {
    fs.rmSync(path.resolve(__dirname, 'config/mail_from.blocklist'), { force: true })
})

describe('block_me', () => {
    let plugin

    // Read config (block_me.recipient, block_me.senders) from test/config rather
    // than the real config dir. block_me also appends matched senders to
    // mail_from.blocklist; with this override that write lands in test/config too.
    beforeEach(() => {
        plugin = makePlugin('block_me', { register: false, configDir: __dirname })
    })

    describe('hook_data', () => {
        it('enables body parsing and calls next', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            const conn = makeConnection({ withTxn: true })
            conn.transaction.parse_body = false
            plugin.hook_data((rc) => {
                assert.equal(rc, undefined)
                assert.equal(conn.transaction.parse_body, true)
                done()
            }, conn)

}))
    })

    describe('hook_data_post', () => {
        it('calls next when not relaying', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            const conn = makeConnection({ withTxn: true })
            plugin.hook_data_post((rc) => {
                assert.equal(rc, undefined)
                done()
            }, conn)

}))

        it('calls next when transaction is missing', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            const conn = makeConnection()
            conn.relaying = true
            conn.transaction = null
            plugin.hook_data_post((rc) => {
                assert.equal(rc, undefined)
                done()
            }, conn)

}))

        it('calls next when more than one recipient', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            const conn = makeConnection({
                relaying: true,
                rcptTo: ['blocklist@example.com', 'other@example.com'],
            })
            plugin.hook_data_post((rc) => {
                assert.equal(rc, undefined)
                done()
            }, conn)

}))

        it('calls next when recipient does not match configured address', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            const conn = makeConnection({ relaying: true, rcptTo: ['other@example.com'] })
            plugin.hook_data_post((rc) => {
                assert.equal(rc, undefined)
                done()
            }, conn)

}))

        it('denies when sender is not in the allowed senders list', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            const conn = makeConnection({
                relaying: true,
                mailFrom: 'notallowed@example.com',
                rcptTo: ['blocklist@example.com'],
            })
            plugin.hook_data_post((rc, msg) => {
                assert.equal(rc, DENY)
                assert.ok(msg.includes('not allowed'))
                done()
            }, conn)

}))

        it('calls next when no From header found in body', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            const conn = makeConnection({
                relaying: true,
                mailFrom: 'sender@example.com',
                rcptTo: ['blocklist@example.com'],
            })
            conn.transaction.body = { bodytext: 'No from header here', children: [] }
            plugin.hook_data_post((rc) => {
                assert.equal(rc, undefined)
                // note should not be set since no From header
                assert.equal(conn.transaction.notes.block_me, undefined)
                done()
            }, conn)

}))

        it('sets block_me note and calls next when From is extracted', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            const conn = makeConnection({
                relaying: true,
                mailFrom: 'sender@example.com',
                rcptTo: ['blocklist@example.com'],
            })
            conn.transaction.body = {
                bodytext: 'From: Test User <block_target@example.com>',
                children: [],
            }
            plugin.hook_data_post((rc) => {
                assert.equal(rc, undefined)
                assert.equal(conn.transaction.notes.block_me, 1)
                done()
            }, conn)

}))
    })

    describe('hook_queue', () => {
        it('returns OK when block_me note is set on transaction', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            const conn = makeConnection({ withTxn: true })
            conn.transaction.notes.block_me = 1
            plugin.hook_queue((rc) => {
                assert.equal(rc, OK)
                done()
            }, conn)

}))

        it('calls next when block_me note is not set', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            const conn = makeConnection({ withTxn: true })
            plugin.hook_queue((rc) => {
                assert.equal(rc, undefined)
                done()
            }, conn)

}))
    })
})
