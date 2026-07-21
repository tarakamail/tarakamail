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
import util_hmailitemModule from '../fixtures/util_hmailitem'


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

const util_hmailitem = util_hmailitemModule

let outbound_context = { TODOItem, exports: outbound }
let queue_dir

// ── Helpers ───────────────────────────────────────────────────────────────────

const ensureQueueDir = async () => {
    queue_dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'tarakamail-bounce-net-'))
    outbound_context = { TODOItem, exports: createOutboundRuntime({ queueDir: queue_dir }) }
}

const cleanQueueDir = async () => {
    if (queue_dir) await fs.promises.rm(queue_dir, { recursive: true, force: true })
    queue_dir = undefined
}

/** Creates a mock HMailItem, resolving with it or rejecting on error. */
const mockHMailItem = (ctx, opts = {}) =>
    new Promise((resolve, reject) => {
        util_hmailitem.newMockHMailItem(ctx, reject, opts, resolve)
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
        trigger: (h) => HMailItem.prototype.get_mx_respond.apply(h, [constants.deny, {}]),
    },
    {
        name: 'get_mx=DENYSOFT triggers temp_fail with dsn_status 4.1.2',
        method: 'temp_fail',
        status: '4.1.2',
        setup: (h) => {
            h.domain = h.todo.domain
        },
        trigger: (h) => HMailItem.prototype.get_mx_respond.apply(h, [constants.denysoft, {}]),
    },
    {
        name: 'get_mx_error({code:NXDOMAIN}) triggers bounce with dsn_status 5.1.2',
        method: 'bounce',
        status: '5.1.2',
        trigger: (h) => HMailItem.prototype.get_mx_error.apply(h, [{ code: dns.NXDOMAIN }]),
    },
    {
        name: "get_mx_error({code:'SOME-OTHER-ERR'}) triggers temp_fail with dsn_status 4.1.0",
        method: 'temp_fail',
        status: '4.1.0',
        trigger: (h) => HMailItem.prototype.get_mx_error.apply(h, [{ code: 'SOME-OTHER-ERR' }, {}]),
    },
    {
        // RFC 7505 NULL MX → DSN.addr_null_mx → 5.1.10 (per @tarakamail/dsn).
        name: 'found_mx with NULL MX (RFC 7505) triggers bounce with dsn_status 5.1.10',
        method: 'bounce',
        status: '5.1.10',
        trigger: (h) => HMailItem.prototype.found_mx.apply(h, [[{ priority: 0, exchange: '' }]]),
    },
    {
        name: 'try_deliver with empty mxlist triggers temp_fail with dsn_status 5.1.2',
        method: 'temp_fail',
        status: '5.1.2',
        setup: (h) => {
            h.mxlist = []
        },
        trigger: (h) => HMailItem.prototype.try_deliver.apply(h, []),
    },
]

describe('outbound_bounce_net_errors', () => {
    beforeEach(ensureQueueDir)
    afterEach(cleanQueueDir)

    for (const { name, method, status, setup, trigger } of testCases) {
        it(name, async () => {
            const mock_hmail = await mockHMailItem(outbound_context)
            if (setup) setup(mock_hmail)
            await interceptAndAssert(
                method,
                (h) => assert.equal(h.todo.rcpt_to[0].dsn_status, status, 'dsn_status'),
                () => trigger(mock_hmail),
            )
        })
    }
})
