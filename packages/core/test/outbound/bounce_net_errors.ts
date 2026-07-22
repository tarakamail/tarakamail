import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/constants'
import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'
const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)
import * as testModule from 'vitest'
import assertModule from 'node:assert'
import dnsModule from 'node:dns'
import fsModule from 'node:fs'
import pathModule from 'node:path'
import os from 'node:os'
import constantsModule from '@tarakamail/constants'
import outboundModule from '../../src/outbound'
import { createOutboundRuntime } from '../../src/outbound'
import todoModule from '../../src/outbound/todo'
import utilHmailitemmodule from '../fixtures/util_hmailitem'


// Testing bounce email contents related to errors occurring during SMTP dialog.
// Strategy: create an HMailItem via fixtures, invoke an outbound method, then
// verify that the correct bounce/temp_fail handler is called.

const { describe, it, beforeEach, afterEach } = testModule
const assert = assertModule
const dns = dnsModule
const fs = fsModule
const path = pathModule

const constants = constantsModule

const outbound = outboundModule
const HMailItem = outbound.HMailItem
const TODOItem = todoModule

const utilHmailitem = utilHmailitemmodule

let outboundContext = { TODOItem, exports: outbound }
let queueDir

// ── Helpers ───────────────────────────────────────────────────────────────────

const ensureQueueDir = async () => {
    queueDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'tarakamail-bounce-net-'))
    outboundContext = { TODOItem, exports: createOutboundRuntime({ queueDir: queueDir }) }
}

const cleanQueueDir = async () => {
    if (queueDir) await fs.promises.rm(queueDir, { recursive: true, force: true })
    queueDir = undefined
}

/** Creates a mock HMailItem, resolving with it or rejecting on error. */
const mockHMailItem = (ctx, opts = {}) =>
    new Promise((resolve, reject) => {
        utilHmailitem.newMockHMailItem(ctx, reject, opts, resolve)
    })

/**
 * Intercepts `HMailItem.prototype[method]`, calls `assertion(this)` when invoked,
 * then triggers the action under test via `trigger()`.
 */
const interceptAndAssert = (method, assertion, trigger) =>
    new Promise((resolve, reject) => {
        const orig = HMailItem.prototype[method]
        HMailItem.prototype[method] = function () {
            try {
                assertion(this)
                resolve()
            } catch (e) {
                reject(e)
            } finally {
                HMailItem.prototype[method] = orig
            }
        }
        trigger()
    })

// ── Tests ─────────────────────────────────────────────────────────────────────

// [method, dsn_status, optional setup fn, trigger fn, test name]
const testCases = [
    {
        name: 'get_mx=DENY triggers bounce with dsn_status 5.1.2',
        method: 'bounce',
        status: '5.1.2',
        setup: (h) => {
            h.domain = h.todo.domain
        },
        trigger: (h) => HMailItem.prototype.getMxRespond.apply(h, [constants.deny, {}]),
    },
    {
        name: 'get_mx=DENYSOFT triggers temp_fail with dsn_status 4.1.2',
        method: 'tempFail',
        status: '4.1.2',
        setup: (h) => {
            h.domain = h.todo.domain
        },
        trigger: (h) => HMailItem.prototype.getMxRespond.apply(h, [constants.denysoft, {}]),
    },
    {
        name: 'get_mx_error({code:NXDOMAIN}) triggers bounce with dsn_status 5.1.2',
        method: 'bounce',
        status: '5.1.2',
        trigger: (h) => HMailItem.prototype.getMxError.apply(h, [{ code: dns.NXDOMAIN }]),
    },
    {
        name: "get_mx_error({code:'SOME-OTHER-ERR'}) triggers temp_fail with dsn_status 4.1.0",
        method: 'tempFail',
        status: '4.1.0',
        trigger: (h) => HMailItem.prototype.getMxError.apply(h, [{ code: 'SOME-OTHER-ERR' }, {}]),
    },
    {
        // RFC 7505 NULL MX → DSN.addr_null_mx → 5.1.10 (per @tarakamail/dsn).
        name: 'found_mx with NULL MX (RFC 7505) triggers bounce with dsn_status 5.1.10',
        method: 'bounce',
        status: '5.1.10',
        trigger: (h) => HMailItem.prototype.foundMx.apply(h, [[{ priority: 0, exchange: '' }]]),
    },
    {
        name: 'try_deliver with empty mxlist triggers temp_fail with dsn_status 5.1.2',
        method: 'tempFail',
        status: '5.1.2',
        setup: (h) => {
            h.mxlist = []
        },
        trigger: (h) => HMailItem.prototype.tryDeliver.apply(h, []),
    },
]

describe('outbound_bounce_net_errors', () => {
    beforeEach(ensureQueueDir)
    afterEach(cleanQueueDir)

    for (const { name, method, status, setup, trigger } of testCases) {
        it(name, async () => {
            const mockHmail = await mockHMailItem(outboundContext)
            if (setup) setup(mockHmail)
            await interceptAndAssert(
                method,
                (h) => assert.equal(h.todo.rcptTo[0].dsnStatus, status, 'dsn_status'),
                () => trigger(mockHmail),
            )
        })
    }
})
