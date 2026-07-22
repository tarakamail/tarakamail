const fixture = {}
import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'
const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)
import * as testModule from 'vitest'
import assertModule from 'node:assert'
import fsModule from 'node:fs'
import pathModule from 'node:path'
import os from 'node:os'
import outboundModule from '../../src/outbound'
import { createOutboundRuntime } from '../../src/outbound'
import todoModule from '../../src/outbound/todo'
import configModule from '../../src/outbound/config'
import utilHmailitemmodule from '../fixtures/util_hmailitem'
import lineSocketmodule from '../fixtures/line_socket'


// Testing bounce email contents related to errors occurring during SMTP dialog.
// These tests simulate a remote SMTP server responding with various error codes
// and verify that Haraka generates correctly formatted RFC 3464 DSN bounce messages.

const { describe, it, beforeEach, afterEach } = testModule
const assert = assertModule
const fs = fsModule
const path = pathModule

// Load outbound/index FIRST to avoid the circular-dependency boot-order issue.
const outbound = outboundModule
const HMailItem = outbound.HMailItem
const TODOItem = todoModule
const obc = configModule

const utilHmailitem = utilHmailitemmodule
const mockSock = lineSocketmodule

obc.cfg.poolConcurrencyMax = 0

let outboundContext = { TODOItem, exports: outbound }
let queueDir

// ── Helpers ───────────────────────────────────────────────────────────────────

const ensureQueueDir = async () => {
    queueDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'tarakamail-bounce-rfc3464-'))
    outboundContext = { TODOItem, exports: createOutboundRuntime({ queueDir: queueDir }) }
}

const cleanQueueDir = async () => {
    if (queueDir) await fs.promises.rm(queueDir, { recursive: true, force: true })
    queueDir = undefined
}

const mockHMailItem = (ctx, opts = {}) =>
    new Promise((resolve, reject) => {
        utilHmailitem.newMockHMailItem(ctx, reject, opts, resolve)
    })

/** Spies on HMailItem.prototype.temp_fail and resolves when called. */
const interceptTempFail = (mockHmail, mockSocket, assertion, conversation) =>
    new Promise((resolve, reject) => {
        const orig = HMailItem.prototype.tempFail
        HMailItem.prototype.tempFail = function () {
            try {
                assertion(this)
                resolve()
            } catch (e) {
                reject(e)
            } finally {
                HMailItem.prototype.tempFail = orig
            }
        }
        utilHmailitem.playTestSmtpConversation(mockHmail, mockSocket, reject, conversation, () => {})
    })

/** Spies on outbound.send_email and resolves when called. */
const interceptSendEmail = (mockHmail, mockSocket, assertion, conversation) =>
    new Promise((resolve, reject) => {
        const orig = outboundContext.exports.sendEmail
        outboundContext.exports.sendEmail = (from, to, contents) => {
            try {
                assertion(contents)
                resolve()
            } catch (e) {
                reject(e)
            } finally {
                outboundContext.exports.sendEmail = orig
            }
        }
        utilHmailitem.playTestSmtpConversation(mockHmail, mockSocket, reject, conversation, () => {})
    })

// ── Shared conversation building blocks ───────────────────────────────────────

const ehloPreamble = [
    { from: 'remote', line: '220 testing-smtp' },
    { from: 'haraka', test: (l) => l.match(/^EHLO /), description: 'EHLO' },
    { from: 'remote', line: '220-testing-smtp' },
    { from: 'remote', line: '220 8BITMIME' },
]
const mailOk = [
    { from: 'haraka', test: 'MAIL FROM:<sender@domain>' },
    { from: 'remote', line: '250 2.1.0 Ok' },
]
const rcptOk = [
    { from: 'haraka', test: 'RCPT TO:<recipient@domain>' },
    { from: 'remote', line: '250 2.1.5 Ok' },
]
const QUIT = { from: 'haraka', test: 'QUIT', endTest: true }

// ── Tests ─────────────────────────────────────────────────────────────────────

// Permanent bounce tests: spy on send_email, check DSN bounce contents
const bounceCases = [
    {
        name: 'MAIL FROM 500 triggers RFC3464 bounce with status 5.0.0',
        statusRe: /^Status: 5\.0\.0/m,
        messageRe: /Absolutely not acceptable\. Basic Test Only\./,
        conversation: [
            ...ehloPreamble,
            { from: 'haraka', test: 'MAIL FROM:<sender@domain>' },
            { from: 'remote', line: '500 5.0.0 Absolutely not acceptable. Basic Test Only.' },
            QUIT,
        ],
    },
    {
        name: 'RCPT-TO 5XX triggers RFC3464 bounce with status 5.1.1',
        statusRe: /^Status: 5\.1\.1/m,
        messageRe: /Not available and will not come back/,
        conversation: [
            ...ehloPreamble,
            ...mailOk,
            { from: 'haraka', test: 'RCPT TO:<recipient@domain>' },
            { from: 'remote', line: '550 5.1.1 Not available and will not come back' },
            QUIT,
        ],
    },
    {
        name: 'DATA 5XX triggers RFC3464 bounce with status 5.6.0',
        statusRe: /^Status: 5\.6\.0/m,
        messageRe: /I never did and will like ascii art cats/,
        conversation: [
            ...ehloPreamble,
            ...mailOk,
            ...rcptOk,
            { from: 'haraka', test: 'DATA' },
            { from: 'remote', line: '550 5.6.0 I never did and will like ascii art cats.' },
            QUIT,
        ],
    },
]

// Temporary failure tests: spy on temp_fail, check DSN rcpt fields
const tempFailCases = [
    {
        name: 'early 3XX response triggers temp_fail with status 3.0.0',
        dsnStatus: '3.0.0',
        dsnAction: 'delayed',
        smtpRe: /No time for you right now/,
        conversation: [
            ...ehloPreamble,
            { from: 'haraka', test: 'MAIL FROM:<sender@domain>' },
            { from: 'remote', line: '300 3.0.0 No time for you right now' },
            QUIT,
        ],
    },
    {
        name: 'RCPT-TO 4XX triggers temp_fail with status 4.0.0',
        dsnStatus: '4.0.0',
        dsnAction: 'delayed',
        smtpRe: /Currently not available\. Try again later\./,
        conversation: [
            ...ehloPreamble,
            ...mailOk,
            { from: 'haraka', test: 'RCPT TO:<recipient@domain>' },
            { from: 'remote', line: '400 4.0.0 Currently not available. Try again later.' },
            QUIT,
        ],
    },
    {
        name: 'DATA 4XX triggers temp_fail with status 4.6.0',
        dsnStatus: '4.6.0',
        dsnAction: 'delayed',
        smtpRe: /Currently I do not like ascii art cats\./,
        conversation: [
            ...ehloPreamble,
            ...mailOk,
            ...rcptOk,
            { from: 'haraka', test: 'DATA' },
            { from: 'remote', line: '450 4.6.0 Currently I do not like ascii art cats.' },
            QUIT,
        ],
    },
]

describe('outbound_bounce_rfc3464', () => {
    beforeEach(ensureQueueDir)
    afterEach(cleanQueueDir)

    describe('permanent bounce (send_email)', () => {
        for (const { name, statusRe, messageRe, conversation } of bounceCases) {
            it(name, async () => {
                const mockHmail = await mockHMailItem(outboundContext)
                const mockSocket = mockSock.connect('testhost', 'testport')
                mockSocket.writable = true
                await interceptSendEmail(
                    mockHmail,
                    mockSocket,
                    (contents) => {
                        assert.match(contents, /^Content-type: message\/delivery-status/m)
                        assert.match(contents, /^Final-Recipient: rfc822;recipient@domain/m)
                        assert.match(contents, /^Action: failed/m)
                        assert.match(contents, statusRe)
                        assert.match(contents, messageRe)
                    },
                    conversation,
                )
            })
        }
    })

    describe('temporary failure (temp_fail)', () => {
        for (const { name, dsnStatus, dsnAction, smtpRe, conversation } of tempFailCases) {
            it(name, async () => {
                const mockHmail = await mockHMailItem(outboundContext)
                const mockSocket = mockSock.connect('testhost', 'testport')
                mockSocket.writable = true
                await interceptTempFail(
                    mockHmail,
                    mockSocket,
                    (h) => {
                        assert.equal(h.todo.rcptTo[0].dsnStatus, dsnStatus)
                        assert.equal(h.todo.rcptTo[0].dsnAction, dsnAction)
                        assert.match(h.todo.rcptTo[0].dsnSmtpResponse, smtpRe)
                    },
                    conversation,
                )
            })
        }
    })
})

export default fixture
