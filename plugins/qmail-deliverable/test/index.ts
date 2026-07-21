import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/constants'
import { afterEach, beforeEach, describe, it } from 'vitest'

import { Address } from '@tarakamail/email-address'
import assert from 'node:assert'

import fixtures from '@tarakamail/test-fixtures'

const testState = {}

const { makeConnection, makePlugin } = fixtures

const smtp_ini = { main: {}, headers: {} }

function isolateConfig(plugin) {
  const get = plugin.config.get.bind(plugin.config)
  plugin.config.get = (...args) => structuredClone(get(...args))
}

function _set_up() {
  testState.plugin = makePlugin('qmail-deliverable', { register: false })
  isolateConfig(testState.plugin)
  testState.connection = makeConnection({ withTxn: true })
}

function _set_up_cfg() {
  testState.plugin = makePlugin('qmail-deliverable', { register: false })
  isolateConfig(testState.plugin)
  testState.connection = makeConnection({ withTxn: true })

  testState.plugin.register()
}

function _set_up_no_txn() {
  testState.plugin = makePlugin('qmail-deliverable', { register: false })
  isolateConfig(testState.plugin)
  testState.connection = makeConnection()
  // intentionally no init_transaction() — simulates a remote disconnect
}

function _set_up_cfg_no_txn() {
  testState.plugin = makePlugin('qmail-deliverable', { register: false })
  isolateConfig(testState.plugin)
  testState.connection = makeConnection()
  // intentionally no init_transaction() — simulates a remote disconnect
  testState.plugin.register()
}

describe('load_qmd_ini', function () {
  beforeEach(_set_up)

  it('loads config', function () {
    testState.plugin.load_qmd_ini()
    assert.ok(testState.plugin.cfg.main.check_mail_from)
  })
})

describe('register', function () {
  beforeEach(_set_up)

  it('loads the config', function () {
    testState.plugin.register()
    assert.ok(testState.plugin.cfg.main.check_mail_from)
  })

  it('registers the mail hook', function () {
    testState.plugin.register()
    assert.equal(testState.plugin.hooks.mail, 'check_mail_from')
  })
})

describe('get_host', function () {
  beforeEach(_set_up)

  it('gets default host', function () {
    testState.plugin.cfg = { main: { host: undefined } }
    assert.equal(testState.plugin.get_host('example.com'), '127.0.0.1')
  })

  it('gets main host', function () {
    testState.plugin.cfg = { main: { host: '127.1.1.1' } }
    assert.equal(testState.plugin.get_host('example.com'), '127.1.1.1')
  })

  it('gets per-domain host', function () {
    testState.plugin.cfg = {
      main: { host: '127.1.1.1' },
      'example.com': { host: '127.2.2.2' },
    }
    assert.equal(testState.plugin.get_host('example.com'), '127.2.2.2')
  })
})

describe('get_next_hop', function () {
  beforeEach(_set_up)

  it('prefers explicit per-domain next_hop', function () {
    testState.plugin.cfg = {
      main: { host: '127.0.0.1', next_hop: 'smtp://main-hop' },
      'example.com': { next_hop: 'lmtp://domain-hop' },
    }
    assert.equal(testState.plugin.get_next_hop('example.com', 'smtp_forward'), 'lmtp://domain-hop')
  })

  it('falls back to lmtp host URI when queue is lmtp', function () {
    testState.plugin.cfg = {
      main: { host: '127.9.9.9' },
    }
    assert.equal(testState.plugin.get_next_hop('example.com', 'lmtp'), 'lmtp://127.9.9.9')
  })
})

describe('get_queue', function () {
  beforeEach(_set_up)

  it('gets main queue', function () {
    testState.plugin.cfg = { main: { queue: 'outbound' } }
    assert.equal(testState.plugin.get_queue('example.com'), 'outbound')
  })

  it('gets per-domain queue', function () {
    testState.plugin.cfg = {
      main: { queue: 'outbound' },
      'example.com': { queue: 'lmtp' },
    }
    assert.equal(testState.plugin.get_queue('example.com'), 'lmtp')
  })
})

describe('get_port', function () {
  beforeEach(_set_up)

  it('gets default port', function () {
    testState.plugin.cfg = { main: { port: undefined } }
    assert.equal(testState.plugin.get_port('example.com'), 8998)
  })

  it('gets per-domain port', function () {
    testState.plugin.cfg = {
      main: { port: 8998 },
      'example.com': { port: 19000 },
    }
    assert.equal(testState.plugin.get_port('example.com'), 19000)
  })
})

describe('do_qmd_response', function () {
  beforeEach(_set_up_cfg)
  const rcpt = new Address('<user@example.com>')

  it('queue=undefined, dir', async function () {
    testState.plugin.cfg = {
      main: { host: '1.2.3.4' },
    }
    await new Promise((resolve) => {
      testState.plugin.do_qmd_response([OK, 'vpopmail dir'], testState.connection, rcpt, () => {
        assert.equal(testState.connection.transaction.notes.get('queue.wants'), undefined)
        assert.equal(testState.connection.transaction.notes.get('queue.next_hop'), 'smtp://1.2.3.4')
        resolve()
      })
    })
  })

  it('queue=undefined, alias', async function () {
    testState.plugin.cfg = {
      main: { host: '1.2.3.4' },
    }
    await new Promise((resolve) => {
      testState.plugin.do_qmd_response([OK, 'vpopmail alias'], testState.connection, rcpt, () => {
        assert.equal(testState.connection.transaction.notes.get('queue.wants'), undefined)
        assert.equal(testState.connection.transaction.notes.get('queue.next_hop'), 'smtp://1.2.3.4')
        resolve()
      })
    })
  })

  it('example.com: queue=undefined, dir', async function () {
    testState.plugin.cfg['example.com'] = { host: '1.2.3.4' }
    await new Promise((resolve) => {
      testState.plugin.do_qmd_response([OK, 'vpopmail dir'], testState.connection, rcpt, () => {
        assert.equal(testState.connection.transaction.notes.get('queue.wants'), undefined)
        assert.equal(testState.connection.transaction.notes.get('queue.next_hop'), 'smtp://1.2.3.4')
        resolve()
      })
    })
  })

  it('example.com: queue=undefined, forward', async function () {
    testState.plugin.cfg['example.com'] = { host: '1.2.3.4' }
    await new Promise((resolve) => {
      testState.plugin.do_qmd_response([OK, 'vpopmail forward'], testState.connection, rcpt, () => {
        assert.equal(testState.connection.transaction.notes.get('queue.wants'), undefined)
        assert.equal(testState.connection.transaction.notes.get('queue.next_hop'), 'smtp://1.2.3.4')
        resolve()
      })
    })
  })

  it('example.com: queue=smtp_forward', async function () {
    testState.plugin.cfg['example.com'] = { host: '1.2.3.4', queue: 'smtp_forward' }
    await new Promise((resolve) => {
      testState.plugin.do_qmd_response([OK, 'vpopmail dir'], testState.connection, rcpt, () => {
        assert.equal(testState.connection.transaction.notes.get('queue.wants'), 'smtp_forward')
        assert.equal(testState.connection.transaction.notes.get('queue.next_hop'), 'smtp://1.2.3.4')
        resolve()
      })
    })
  })

  it('example.com: next_hop=lmtp sets LMTP', async function () {
    testState.plugin.cfg.main.queue = 'smtp_forward'
    testState.plugin.cfg['example.com'] = {
      host: '1.2.3.4',
      next_hop: 'lmtp://5.6.7.8',
    }
    await new Promise((resolve) => {
      testState.plugin.do_qmd_response([OK, 'vpopmail dir'], testState.connection, rcpt, () => {
        assert.equal(testState.connection.transaction.notes.get('queue.wants'), 'lmtp')
        assert.equal(testState.connection.transaction.notes.get('queue.next_hop'), 'lmtp://5.6.7.8')
        resolve()
      })
    })
  })

  it('example.com: next_hop=lmtp + alias = smtp_forward', async function () {
    testState.plugin.cfg.main.queue = 'smtp_forward'
    testState.plugin.cfg['example.com'] = {
      host: '1.2.3.4',
      next_hop: 'lmtp://5.6.7.8',
    }
    await new Promise((resolve) => {
      testState.plugin.do_qmd_response([OK, 'vpopmail alias'], testState.connection, rcpt, () => {
        assert.equal(testState.connection.transaction.notes.get('queue.wants'), 'smtp_forward')
        assert.equal(testState.connection.transaction.notes.get('queue.next_hop'), 'lmtp://5.6.7.8')
        resolve()
      })
    })
  })

  it('example.com: queue=smtp_forward sets queue.wants & queue.next_hop', async function () {
    testState.plugin.cfg['example.com'] = { host: '1.2.3.4', queue: 'smtp_forward' }
    await new Promise((resolve) => {
      testState.plugin.do_qmd_response([OK, 'vpopmail dir'], testState.connection, rcpt, () => {
        assert.equal(testState.connection.transaction.notes.get('queue.wants'), 'smtp_forward')
        assert.equal(testState.connection.transaction.notes.get('queue.next_hop'), 'smtp://1.2.3.4')
        resolve()
      })
    })
  })

  it('example.com: queue=lmtp sets queue.wants & queue.next_hop', async function () {
    testState.plugin.cfg['example.com'] = { host: '1.2.3.5', queue: 'lmtp' }
    await new Promise((resolve) => {
      testState.plugin.do_qmd_response([OK, 'vpopmail dir'], testState.connection, rcpt, () => {
        assert.equal(testState.connection.transaction.notes.get('queue.wants'), 'lmtp')
        assert.equal(testState.connection.transaction.notes.get('queue.next_hop'), 'lmtp://1.2.3.5')
        resolve()
      })
    })
  })

  it('example.com: split txn, 1st recipient', async function () {
    testState.plugin.cfg['example.com'] = { host: '1.2.3.5', queue: 'lmtp' }
    testState.connection.transaction.rcpt_to.push(new Address('matt@other-domain.com'))

    await new Promise((resolve) => {
      testState.plugin.do_qmd_response([OK, 'vpopmail dir'], testState.connection, rcpt, () => {
        assert.equal(testState.connection.transaction.notes.get('queue.wants'), 'lmtp')
        assert.equal(testState.connection.transaction.notes.get('queue.next_hop'), 'lmtp://1.2.3.5')
        resolve()
      })
    })
  })

  it('example.com: split txn, different next_hop', async function () {
    testState.plugin.cfg['example.com'] = { host: '1.2.3.5', queue: 'lmtp' }
    testState.connection.transaction.rcpt_to.push(rcpt, new Address('matt@other-domain.com'))
    testState.connection.transaction.notes.set('queue.next_hop', 'smtp://2.3.4.5')

    await new Promise((resolve) => {
      testState.plugin.do_qmd_response([OK, 'vpopmail dir'], testState.connection, rcpt, () => {
        assert.equal(testState.connection.transaction.notes.get('queue.wants'), 'outbound')
        assert.equal(testState.connection.transaction.notes.get('queue.next_hop'), undefined)
        resolve()
      })
    })
  })

  it('returns next() when qmd response code is undefined and not relaying', async function () {
    await new Promise((resolve) => {
      testState.plugin.do_qmd_response([undefined, 'unknown'], testState.connection, rcpt, (code, msg) => {
        assert.equal(code, undefined)
        assert.equal(msg, undefined)
        resolve()
      })
    })
  })

  it('returns CONT when qmd response is non-OK and not relaying', async function () {
    await new Promise((resolve) => {
      testState.plugin.do_qmd_response([DENY, 'not local'], testState.connection, rcpt, (code, msg) => {
        assert.equal(code, CONT)
        assert.equal(msg, 'not local')
        resolve()
      })
    })
  })

  it('returns DENYSOFT on split defer policy', async function () {
    testState.plugin.cfg['example.com'] = {
      host: '1.2.3.5',
      queue: 'lmtp',
      split: 'defer',
    }
    testState.connection.transaction.rcpt_to.push(rcpt, new Address('matt@other-domain.com'))
    testState.connection.transaction.notes.set('queue.next_hop', 'smtp://2.3.4.5')

    await new Promise((resolve) => {
      testState.plugin.do_qmd_response([OK, 'vpopmail dir'], testState.connection, rcpt, (code, msg) => {
        assert.equal(code, DENYSOFT)
        assert.equal(msg, 'Split transaction, retry soon')
        resolve()
      })
    })
  })
})

describe('get_qmd_response', function () {
  beforeEach(function () {
    _set_up.call(this)
    testState.plugin.cfg = { main: {} }
    testState.plugin.originalFetch = testState.plugin.fetch
  })

  afterEach(function () {
    testState.plugin.fetch = testState.plugin.originalFetch
  })

  it('resolves a decoded response', async function () {
    testState.plugin.fetch = async (resource, options) => {
      assert.equal(resource, 'http://127.0.0.1:8998/qd1/deliverable?user%40example.com')
      assert.equal(options.method, 'GET')
      assert.equal(options.headers?.Connection, 'close')

      return {
        ok: true,
        status: 200,
        headers: {
          entries() {
            return [['content-type', 'text/plain']]
          },
        },
        text: async () => '241',
      }
    }

    const result = await testState.plugin.get_qmd_response(
      testState.connection,
      new Address('<user@example.com>'),
    )

    assert.deepEqual(result, [OK, 'normal delivery'])
  })

  it('rejects on fetch error', async function () {
    testState.plugin.fetch = async () => {
      throw new Error('connect failed')
    }

    const res = await testState.plugin.get_qmd_response(
      testState.connection,
      new Address('<user@example.com>'),
    )
    assert.equal(res, undefined)
  })

  it('passes AbortSignal.timeout to fetch using configured timeout', async function () {
    testState.plugin.cfg = { main: { timeout: 10 } }

    let capturedSignal
    testState.plugin.fetch = async (resource, options) => {
      capturedSignal = options.signal
      return {
        ok: true,
        status: 200,
        headers: {
          entries() {
            return []
          },
        },
        text: async () => '241',
      }
    }

    await testState.plugin.get_qmd_response(testState.connection, new Address('<user@example.com>'))
    assert.ok(capturedSignal instanceof AbortSignal)
  })

  it('returns undefined on timeout (AbortError)', async function () {
    testState.plugin.fetch = async () => {
      const err = new DOMException('The operation was aborted', 'AbortError')
      throw err
    }

    const res = await testState.plugin.get_qmd_response(
      testState.connection,
      new Address('<user@example.com>'),
    )
    assert.equal(res, undefined)
  })

  it('recovers afterAll QMD disconnects following the first response', async function () {
    // Regression test: QMD closes the connection afterAll responding (Connection: close).
    // A subsequent fetch must not inherit any broken state — it should succeed on
    // a fresh call and return undefined on the disconnected one.
    let callCount = 0
    const successResponse = () => ({
      ok: true,
      status: 200,
      headers: { entries: () => [] },
      text: async () => '241', // 0xf1 = normal delivery
    })

    testState.plugin.fetch = async () => {
      callCount++
      if (callCount === 1) return successResponse() // auto-verify succeeds
      if (callCount === 2) throw new Error('ECONNRESET') // QMD drops connection
      return successResponse() // reconnect succeeds
    }

    const addr = new Address('<user@example.com>')

    // 1st call — simulates the auto-verification (check_mail_from)
    const res1 = await testState.plugin.get_qmd_response(testState.connection, addr)
    assert.deepEqual(res1, [OK, 'normal delivery'])

    // 2nd call — QMD closes the connection (Connection: close side-effect)
    const res2 = await testState.plugin.get_qmd_response(testState.connection, addr)
    assert.equal(res2, undefined)

    // 3rd call — fresh connection; must work as if nothing happened
    const res3 = await testState.plugin.get_qmd_response(testState.connection, addr)
    assert.deepEqual(res3, [OK, 'normal delivery'])

    assert.equal(callCount, 3)
  })
})

describe('check_mail_from', function () {
  beforeEach(_set_up_cfg)

  it('skips when check_mail_from is disabled', async function () {
    testState.plugin.cfg.main.check_mail_from = false

    let called = false
    testState.plugin.get_qmd_response = async () => {
      called = true
      return [OK, 'normal delivery']
    }

    let nextCode
    await testState.plugin.check_mail_from(
      (code) => {
        nextCode = code
      },
      testState.connection,
      [new Address('<user@example.com>')],
    )

    assert.equal(called, false)
    assert.equal(nextCode, undefined)
  })

  it('accepts and marks local sender when qmd returns OK', async function () {
    testState.plugin.get_qmd_response = async () => [OK, 'normal delivery']

    let nextCode
    await testState.plugin.check_mail_from(
      (code) => {
        nextCode = code
      },
      testState.connection,
      [new Address('<user@example.com>')],
    )

    assert.equal(nextCode, undefined)
    assert.equal(testState.connection.transaction.notes.local_sender, 'example.com')
  })

  it('calls next() without DENY when qmd is unavailable (returns undefined)', async function () {
    testState.plugin.get_qmd_response = async () => undefined

    let nextCode
    await testState.plugin.check_mail_from(
      (code) => {
        nextCode = code
      },
      testState.connection,
      [new Address('<user@example.com>')],
    )

    assert.equal(nextCode, undefined)
  })

  it('skips with null result when MAIL FROM has no address', async function () {
    let called = false
    testState.plugin.get_qmd_response = async () => {
      called = true
    }

    let nextCode
    await testState.plugin.check_mail_from(
      (code) => {
        nextCode = code
      },
      testState.connection,
      [new Address('<>')],
    )

    assert.equal(called, false)
    assert.equal(nextCode, undefined)
  })

  it('calls next() when qmd decode returns [undefined, reason]', async function () {
    testState.plugin.get_qmd_response = async () => [undefined, 'unknown rv(ab)']

    let nextCode
    await testState.plugin.check_mail_from(
      (code) => {
        nextCode = code
      },
      testState.connection,
      [new Address('<user@example.com>')],
    )

    assert.equal(nextCode, undefined)
  })

  it('calls next(CONT) when qmd returns a non-OK denial code', async function () {
    testState.plugin.get_qmd_response = async () => [DENY, 'not local']

    let nextCode
    let nextMsg
    await testState.plugin.check_mail_from(
      (code, msg) => {
        nextCode = code
        nextMsg = msg
      },
      testState.connection,
      [new Address('<user@example.com>')],
    )

    assert.equal(nextCode, CONT)
    assert.match(nextMsg, /not local/)
  })

  it('calls next(DENYSOFT) when get_qmd_response throws', async function () {
    testState.plugin.get_qmd_response = async () => {
      throw new Error('unexpected failure')
    }

    let nextCode
    let nextMsg
    await testState.plugin.check_mail_from(
      (code, msg) => {
        nextCode = code
        nextMsg = msg
      },
      testState.connection,
      [new Address('<user@example.com>')],
    )

    assert.equal(nextCode, DENYSOFT)
    assert.equal(nextMsg, 'unexpected failure')
  })
})

describe('hook_rcpt', function () {
  beforeEach(_set_up_cfg)

  it('passes qmd response to do_qmd_response', async function () {
    const rcpt = new Address('<user@example.com>')
    testState.plugin.get_qmd_response = async () => [OK, 'normal delivery']

    let called = false
    testState.plugin.do_qmd_response = (qmd_res, connection, addr, next) => {
      called = true
      assert.deepEqual(qmd_res, [OK, 'normal delivery'])
      assert.equal(addr.address, rcpt.address)
      next()
    }

    await testState.plugin.hook_rcpt(() => {}, testState.connection, [rcpt])
    assert.equal(called, true)
  })

  it('returns DENYSOFT when not relaying and qmd lookup fails', async function () {
    testState.connection.relaying = false
    testState.plugin.get_qmd_response = async () => {
      throw new Error('connect failed')
    }

    let nextCode
    let nextMsg
    await testState.plugin.hook_rcpt(
      (code, msg) => {
        nextCode = code
        nextMsg = msg
      },
      testState.connection,
      [new Address('<user@example.com>')],
    )

    assert.equal(nextCode, DENYSOFT)
    assert.equal(nextMsg, 'error validating email address')
  })

  it('permits relaying when qmd lookup fails', async function () {
    testState.connection.relaying = true
    testState.plugin.get_qmd_response = async () => {
      throw new Error('connect failed')
    }

    let nextCode
    await testState.plugin.hook_rcpt(
      (code) => {
        nextCode = code
      },
      testState.connection,
      [new Address('<user@example.com>')],
    )

    assert.equal(nextCode, OK)
    assert.equal(testState.connection.transaction.notes.get('queue.wants'), 'outbound')
  })
})

describe('decode_qmd_response', function () {
  beforeEach(_set_up)

  it('11', function () {
    const r = testState.plugin.decode_qmd_response(testState.connection, '11')
    assert.equal(DENYSOFT, r[0])
  })
  it('12', function () {
    const r = testState.plugin.decode_qmd_response(testState.connection, '12')
    assert.equal(OK, r[0])
  })
  it('13', function () {
    const r = testState.plugin.decode_qmd_response(testState.connection, '13')
    assert.equal(OK, r[0])
  })
  it('14', function () {
    testState.connection.transaction = {
      mail_from: new Address('<matt@example.com>'),
    }
    let r = testState.plugin.decode_qmd_response(testState.connection, '14')
    assert.equal(OK, r[0])

    testState.connection.transaction.mail_from = new Address('<>')
    r = testState.plugin.decode_qmd_response(testState.connection, '14')
    assert.equal(DENY, r[0])
  })
  it('21', function () {
    const r = testState.plugin.decode_qmd_response(testState.connection, '21')
    assert.equal(DENYSOFT, r[0])
  })
  it('22', function () {
    const r = testState.plugin.decode_qmd_response(testState.connection, '22')
    assert.equal(DENYSOFT, r[0])
  })
  it('2f', function () {
    const r = testState.plugin.decode_qmd_response(testState.connection, '2f')
    assert.equal(DENYSOFT, r[0])
  })
  it('f1', function () {
    const r = testState.plugin.decode_qmd_response(testState.connection, 'f1')
    assert.equal(OK, r[0])
  })
  it('f2', function () {
    const r = testState.plugin.decode_qmd_response(testState.connection, 'f2')
    assert.equal(OK, r[0])
  })
  it('f3', function () {
    const r = testState.plugin.decode_qmd_response(testState.connection, 'f3')
    assert.equal(OK, r[0])
  })
  it('f4', function () {
    const r = testState.plugin.decode_qmd_response(testState.connection, 'f4')
    assert.equal(OK, r[0])
  })
  it('f5', function () {
    const r = testState.plugin.decode_qmd_response(testState.connection, 'f5')
    assert.equal(OK, r[0])
  })
  it('f6', function () {
    const r = testState.plugin.decode_qmd_response(testState.connection, 'f6')
    assert.equal(OK, r[0])
  })
  it('fe', function () {
    const r = testState.plugin.decode_qmd_response(testState.connection, 'fe')
    assert.equal(DENYSOFT, r[0])
  })
  it('ff', function () {
    const r = testState.plugin.decode_qmd_response(testState.connection, 'ff')
    assert.equal(DENY, r[0])
  })
  it('0', function () {
    const r = testState.plugin.decode_qmd_response(testState.connection, '0')
    assert.equal(DENY, r[0])
    assert.equal('not deliverable', r[1])
  })
  it('blah', function () {
    const r = testState.plugin.decode_qmd_response(testState.connection, 'blah')
    assert.equal(undefined, r[0])
  })
})

describe('is_split', function () {
  beforeEach(_set_up_cfg)

  it('returns false for a single recipient', function () {
    testState.plugin.cfg['example.com'] = { host: '1.2.3.5', queue: 'lmtp' }
    testState.connection.transaction.rcpt_to.push(new Address('<matt@example.com>'))
    assert.equal(testState.plugin.is_split(testState.connection.transaction, 'lmtp', 'smtp://1.2.3.5'), false)
  })

  it('returns false for two recipients with same next hop', function () {
    testState.plugin.cfg['example.com'] = { host: '1.2.3.5', queue: 'lmtp' }
    testState.connection.transaction.rcpt_to.push(
      new Address('<1@example.com>'),
      new Address('<2@example.com>'),
    )
    assert.equal(testState.plugin.is_split(testState.connection.transaction, 'lmtp', 'smtp://1.2.3.5'), false)
  })

  it('returns true for two recipients with different queue.wants', function () {
    testState.connection.transaction.notes.set('queue.wants', 'outbound')
    testState.connection.transaction.notes.set('queue.next_hop', 'smtp//1.2.3.5')
    testState.connection.transaction.rcpt_to.push(
      new Address('<1@example.com>'),
      new Address('<2@test-example.com>'),
    )
    assert.equal(testState.plugin.is_split(testState.connection.transaction, 'lmtp', 'smtp://1.2.3.5'), true)
  })

  it('returns true for two recipients with different next hops', function () {
    // testState.plugin.cfg['example.com'] = { host: '1.2.3.5', queue: 'lmtp' }
    testState.connection.transaction.notes.set('queue.wants', 'outbound')
    testState.connection.transaction.notes.set('queue.next_hop', 'smtp//1.2.3.5')
    testState.connection.transaction.rcpt_to.push(
      new Address('<1@example.com>'),
      new Address('<2@test-example.com>'),
    )
    assert.equal(
      testState.plugin.is_split(testState.connection.transaction, 'outbound', 'smtp://1.2.3.6'),
      true,
    )
  })
})

describe('hook_get_mx', function () {
  beforeEach(_set_up_cfg)

  it('returns nothing unless queue.wants=lmtp', async function () {
    const hmail = new fixtures.transaction.createTransaction(null, smtp_ini)
    hmail.todo = { notes: hmail.notes }

    await new Promise((resolve) => {
      testState.plugin.hook_get_mx(
        (code, msg) => {
          assert.equal(code, undefined)
          assert.equal(msg, undefined)
          resolve()
        },
        hmail,
        'example.com',
      )
    })
  })

  it('returns MX when queue.wants=lmtp', async function () {
    const hmail = new fixtures.transaction.createTransaction(null, smtp_ini)
    hmail.todo = { notes: hmail.notes }
    hmail.todo.notes.set('queue.wants', 'lmtp')

    await new Promise((resolve) => {
      testState.plugin.hook_get_mx(
        (code, mx) => {
          assert.equal(code, OK)
          assert.deepEqual(mx, {
            exchange: '127.0.0.1',
            port: 24,
            priority: 0,
            using_lmtp: true,
          })
          resolve()
        },
        hmail,
        'example.com',
      )
    })
  })

  it('MX steered by queue.next_hop', async function () {
    const hmail = new fixtures.transaction.createTransaction(null, smtp_ini)
    hmail.todo = { notes: hmail.notes }
    hmail.todo.notes.set('queue.wants', 'lmtp')
    hmail.todo.notes.set('queue.next_hop', 'lmtp://127.1.1.1:23')

    await new Promise((resolve) => {
      testState.plugin.hook_get_mx(
        (code, mx) => {
          assert.equal(code, OK)
          assert.deepEqual(mx, {
            exchange: '127.1.1.1',
            port: 23,
            priority: 0,
            using_lmtp: true,
          })
          resolve()
        },
        hmail,
        'example.com',
      )
    })
  })

  it('MX parses host and port from queue.next_hop with credentials', async function () {
    const hmail = new fixtures.transaction.createTransaction(null, smtp_ini)
    hmail.todo = { notes: hmail.notes }
    hmail.todo.notes.set('queue.wants', 'lmtp')
    hmail.todo.notes.set('queue.next_hop', 'lmtp://user:pass@127.1.1.1:23')

    await new Promise((resolve) => {
      testState.plugin.hook_get_mx(
        (code, mx) => {
          assert.equal(code, OK)
          assert.deepEqual(mx, {
            auth_pass: 'pass',
            auth_type: 'plain',
            auth_user: 'user',
            exchange: '127.1.1.1',
            port: '23',
            priority: 0,
            using_lmtp: true,
          })
          resolve()
        },
        hmail,
        'example.com',
      )
    })
  })
})

describe('hook_queue (no transaction)', function () {
  beforeEach(function () {
    _set_up_no_txn.call(this)
    delete process.env.HARAKA
    testState.plugin.register()
  })
  afterEach(function () {
    delete process.env.HARAKA
  })

  it('returns next() without crashing when transaction is absent', function () {
    let nextCalled = false
    let nextCode
    testState.plugin.hook_queue((code) => {
      nextCalled = true
      nextCode = code
    }, testState.connection)
    assert.equal(nextCalled, true)
    assert.equal(nextCode, undefined)
  })
})

describe('hook_queue', function () {
  beforeEach(function () {
    _set_up.call(this)
    delete process.env.HARAKA
    testState.plugin.register()
  })
  afterEach(function () {
    delete process.env.HARAKA
  })

  it('does nothing for non-outbound queue values', function () {
    testState.connection.transaction.notes.set('queue.wants', 'smtp_forward')

    let nextCalled = false
    testState.plugin.hook_queue(() => {
      nextCalled = true
    }, testState.connection)

    assert.equal(nextCalled, true)
  })

  it('routes to outbound sender for lmtp queue', function () {
    process.env.HARAKA = '1'
    testState.plugin.haraka_require = (mod) => {
      assert.equal(mod, 'outbound')
      return {
        send_trans_email: (txn, next) => {
          assert.equal(txn, testState.connection.transaction)
          next(OK)
        },
      }
    }
    testState.plugin.register()

    testState.connection.transaction.notes.set('queue.wants', 'lmtp')
    let nextCode
    testState.plugin.hook_queue((code) => {
      nextCode = code
    }, testState.connection)

    assert.equal(nextCode, OK)
  })

  it('returns DENYSOFT when outbound is unavailable', function () {
    testState.connection.transaction.notes.set('queue.wants', 'lmtp')

    let nextCode
    let nextMsg
    testState.plugin.hook_queue((code, msg) => {
      nextCode = code
      nextMsg = msg
    }, testState.connection)

    assert.equal(nextCode, DENYSOFT)
    assert.equal(nextMsg, 'outbound is unavailable')
  })
})

describe('do_qmd_response (no transaction)', function () {
  beforeEach(_set_up_cfg_no_txn)
  const rcpt = new Address('<user@example.com>')

  it('calls next() without crashing when transaction is absent', async function () {
    await new Promise((resolve) => {
      testState.plugin.do_qmd_response([OK, 'vpopmail dir'], testState.connection, rcpt, (code, msg) => {
        assert.equal(code, undefined)
        assert.equal(msg, undefined)
        resolve()
      })
    })
  })
})

describe('decode_qmd_response (no transaction)', function () {
  beforeEach(_set_up_no_txn)

  it('14: returns DENY for null sender when transaction is absent', function () {
    const r = testState.plugin.decode_qmd_response(testState.connection, '14')
    assert.equal(r[0], DENY)
    assert.equal(r[1], 'mailing lists do not accept null senders')
  })
})

describe('check_mail_from (no transaction)', function () {
  beforeEach(_set_up_cfg_no_txn)

  it('handles missing transaction gracefully when qmd returns OK', async function () {
    testState.plugin.get_qmd_response = async () => [OK, 'normal delivery']

    let nextCode
    await testState.plugin.check_mail_from(
      (code) => {
        nextCode = code
      },
      testState.connection,
      [new Address('<user@example.com>')],
    )

    assert.equal(nextCode, undefined)
  })

  it('calls next() without DENY when qmd is unavailable', async function () {
    testState.plugin.get_qmd_response = async () => undefined

    let nextCode
    await testState.plugin.check_mail_from(
      (code) => {
        nextCode = code
      },
      testState.connection,
      [new Address('<user@example.com>')],
    )

    assert.equal(nextCode, undefined)
  })
})

describe('hook_rcpt (no transaction)', function () {
  beforeEach(_set_up_cfg_no_txn)

  it('calls next() without crashing when qmd returns OK', async function () {
    testState.plugin.get_qmd_response = async () => [OK, 'normal delivery']

    let nextCode
    await testState.plugin.hook_rcpt(
      (code) => {
        nextCode = code
      },
      testState.connection,
      [new Address('<user@example.com>')],
    )

    // do_qmd_response returns next() with no args when transaction is absent
    assert.equal(nextCode, undefined)
  })

  it('returns DENYSOFT when qmd lookup fails and not relaying', async function () {
    testState.connection.relaying = false
    testState.plugin.get_qmd_response = async () => {
      throw new Error('connect failed')
    }

    let nextCode
    let nextMsg
    await testState.plugin.hook_rcpt(
      (code, msg) => {
        nextCode = code
        nextMsg = msg
      },
      testState.connection,
      [new Address('<user@example.com>')],
    )

    assert.equal(nextCode, DENYSOFT)
    assert.equal(nextMsg, 'error validating email address')
  })

  it('calls next() without crashing when relaying and transaction is absent', async function () {
    testState.connection.relaying = true
    testState.plugin.get_qmd_response = async () => {
      throw new Error('connect failed')
    }

    let nextCalled = false
    let nextCode
    await testState.plugin.hook_rcpt(
      (code) => {
        nextCalled = true
        nextCode = code
      },
      testState.connection,
      [new Address('<user@example.com>')],
    )

    // do_relaying returns next() with no args when transaction is absent
    assert.equal(nextCalled, true)
    assert.equal(nextCode, undefined)
  })
})
