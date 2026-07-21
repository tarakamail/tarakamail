import * as testModule from 'vitest'
import assertModule from 'node:assert'
import eventsModule from 'node:events'
import fsModule from 'node:fs'
import pathModule from 'node:path'
import osModule from 'node:os'
import { fileURLToPath } from 'node:url'
import outboundModule from '../../src/outbound'
import { createOutboundQueue } from '../../src/outbound/queue'
import client_poolModule from '../../src/outbound/client_pool'

const testState = {}


const { describe, it, beforeAll, beforeEach, afterEach, afterAll } = testModule
const assert = assertModule
const { EventEmitter } = eventsModule
const fs = fsModule
const path = pathModule
const os = osModule

// Load outbound/index FIRST to avoid the circular-dependency boot-order issue.
const outbound = outboundModule
const Hmail = outbound.HMailItem
const client_pool = client_poolModule
const testRoot = fileURLToPath(new URL('..', import.meta.url))
const queueFixture = (name) => path.join(testRoot, 'queue', name)
const fixture = (name) => path.join(testRoot, 'fixtures', name)
let tempRoot
let testQueue

beforeAll(() => {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tarakamail-hmail-'))
    testQueue = createOutboundQueue({ queueDir: tempRoot })
})

afterAll(() => {
    testQueue.temp_fail_queue.shutdown()
    fs.rmSync(tempRoot, { recursive: true, force: true })
})

// ── Helpers ───────────────────────────────────────────────────────────────────

const onEvent = (emitter, event) => new Promise((resolve) => emitter.once(event, resolve))

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('outbound/hmail', () => {
    let hmail

    beforeEach(() => {
        hmail = new Hmail(
            '1508455115683_1508455115683_0_90253_9Q4o4V_1_haraka',
            queueFixture('1508455115683_1508455115683_0_90253_9Q4o4V_1_haraka'),
            {},
            testQueue,
        )
    })

    describe('socket error/timeout handler robustness (#3388)', () => {
        const mx = { using_lmtp: false, port: 25, exchange: 'mx.example.com', bind: null, bind_helo: 'test' }
        let origRelease

        function makeSocket() {
            const s = new EventEmitter()
            s.name = 'mock'
            s.writable = true
            s.write = () => {}
            s.destroy = () => {}
            return s
        }

        beforeEach(() => {
            origRelease = client_pool.release_client
            client_pool.release_client = () => {}
            hmail.todo = { rcpt_to: [] }
            hmail.try_deliver = () => {}
            hmail.logerror = () => {}
        })

        afterEach(() => {
            client_pool.release_client = origRelease
        })

        it('error then timeout does not throw ERR_UNHANDLED_ERROR', () => {
            const socket = makeSocket()
            hmail.try_deliver_host_on_socket(mx, '1.2.3.4', 25, socket)
            socket.emit('error', new Error('connection refused'))
            assert.doesNotThrow(() => socket.emit('timeout'), 'timeout afterAll error must not crash')
        })

        it('timeout then error does not throw ERR_UNHANDLED_ERROR', () => {
            const socket = makeSocket()
            hmail.try_deliver_host_on_socket(mx, '1.2.3.4', 25, socket)
            socket.emit('timeout')
            assert.doesNotThrow(
                () => socket.emit('error', new Error('late error')),
                'error afterAll timeout must not crash',
            )
        })

        it('multiple timeouts do not throw ERR_UNHANDLED_ERROR', () => {
            const socket = makeSocket()
            hmail.try_deliver_host_on_socket(mx, '1.2.3.4', 25, socket)
            socket.emit('timeout')
            assert.doesNotThrow(() => socket.emit('timeout'), 'second timeout must not crash')
        })
    })

    it('sort_mx orders by priority ascending', () => {
        const sorted = hmail.sort_mx([
            { exchange: 'mx2.example.com', priority: 5 },
            { exchange: 'mx1.example.com', priority: 6 },
        ])
        assert.equal(sorted[0].exchange, 'mx2.example.com')
    })

    it('sort_mx shuffles equal-priority entries', () => {
        const sorted = hmail.sort_mx([
            { exchange: 'mx2.example.com', priority: 5 },
            { exchange: 'mx1.example.com', priority: 6 },
            { exchange: 'mx3.example.com', priority: 6 },
        ])
        assert.equal(sorted[0].exchange, 'mx2.example.com')
        assert.ok(['mx1.example.com', 'mx3.example.com'].includes(sorted[1].exchange))
    })

    it('get_force_tls matches by IP and domain', () => {
        hmail.todo = { domain: 'miss.example.com' }
        hmail.obtls.cfg = { force_tls_hosts: ['1.2.3.4', 'hit.example.com'] }
        assert.equal(hmail.get_force_tls({ exchange: '1.2.3.4' }), true)
        assert.equal(hmail.get_force_tls({ exchange: '1.2.3.5' }), false)
        hmail.todo = { domain: 'hit.example.com' }
        assert.equal(hmail.get_force_tls({ exchange: '1.2.3.5' }), true)
    })
})

const toolongFixture = () => path.join(tempRoot, '1509000000000_1509000000000_0_99999_ToLong_1_haraka')

const makeToolongFixture = () => {
    const buf = Buffer.alloc(50)
    buf.writeUInt32BE(9999, 0) // declares 9999 bytes but file has only 46 afterAll the header
    buf.write('{"domain":"example.com"', 4)
    fs.writeFileSync(toolongFixture(), buf)
}

describe('outbound/hmail.HMailItem — queue file loading', () => {
    beforeAll(makeToolongFixture)

    it('loads a valid queue file', async () => {
        const h = new Hmail(
            '1508455115683_1508455115683_0_90253_9Q4o4V_1_haraka',
            queueFixture('1508455115683_1508455115683_0_90253_9Q4o4V_1_haraka'),
            {},
            testQueue,
        )
        await onEvent(h, 'ready')
        assert.ok(h)
    })

    it('loads a TODO with multibyte chars without error', async () => {
        const h = new Hmail('1507509981169_1507509981169_0_61403_e0Y0Ym_1_qfile', fixture('todo_qfile.txt'), {}, testQueue)
        await onEvent(h, 'ready')
        assert.ok(h)
    })

    it('emits error on too-short declared TODO length', async () => {
        const h = new Hmail(
            '1507509981169_1507509981169_0_61403_e0Y0Ym_1_haraka',
            queueFixture('1507509981169_1507509981169_0_61403_e0Y0Ym_1_haraka'),
            {},
            testQueue,
        )
        const err = await new Promise((resolve) => {
            h.once('ready', () => resolve(null))
            h.once('error', resolve)
        })
        assert.ok(err, 'expected an error for truncated TODO')
    })

    it('emits error on too-long declared TODO length', async () => {
        // Recreate fixture in case a prior run renamed it to the error queue
        makeToolongFixture()
        const h = new Hmail('1509000000000_1509000000000_0_99999_ToLong_1_haraka', toolongFixture(), {}, testQueue)
        const err = await new Promise((resolve) => {
            h.once('ready', () => resolve(null))
            h.once('error', resolve)
        })
        assert.ok(err, 'expected an error for oversized TODO')
    })

    it('skips zero-length file without crash', async () => {
        const h = new Hmail('1507509981169_1507509981169_0_61403_e0Y0Ym_2_zero', queueFixture('zero-length'), {}, testQueue)
        await new Promise((resolve) => {
            h.once('ready', resolve)
            h.once('error', resolve)
        })
        assert.ok(h)
    })

    it('releases queue slot when stat fails on exhausted-retry item (regression #3560)', async () => {
        // When fs.stat fails and num_failures already equals temp_fail_intervals.length,
        // temp_fail() calls convert_temp_failed_to_bounce() while this.todo is null.
        // That must not crash, and must call next_cb() to release the queue slot.
        // attempts=12 in the filename causes num_failures=12 at construction; after
        // temp_fail() increments it to 13 (> temp_fail_intervals.length=12) the
        // overflow path fires with this.todo still null.
        const fname = '1508455115683_1508455115683_12_90253_9Q4o4V_1_haraka'
        const h = new Hmail(fname, '/nonexistent/path/that/cannot/be/stat/ed', {}, testQueue)
        await new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('next_cb was never called')), 2000)
            h.next_cb = () => {
                clearTimeout(timer)
                resolve()
            }
        })
        assert.equal(h.todo, null, 'todo must remain null — file was never readable')
    })

    it('lifecycle: reads and writes a queue file', async () => {
        const h = new Hmail('1507509981169_1507509981169_0_61403_e0Y0Ym_2_qfile', fixture('todo_qfile.txt'), {}, testQueue)

        await onEvent(h, 'ready')

        const tmpfile = path.join(tempRoot, 'delete-me')
        await fs.promises.mkdir(path.dirname(tmpfile), { recursive: true })
        const ws = new fs.WriteStream(tmpfile)

        await new Promise((resolve, reject) => {
            outbound.build_todo(h.todo, ws, () => {
                const ds = h.data_stream()
                ds.pipe(ws)
                ws.on('close', resolve)
                ws.on('error', reject)
            })
        })

        assert.equal(fs.statSync(tmpfile).size, 4204)
        fs.unlinkSync(tmpfile)
    })
})
