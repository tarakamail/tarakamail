import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/constants'
import { beforeEach, afterEach, describe, it } from 'vitest'

import { Address } from '@tarakamail/email-address'
import { makeConnection, makePlugin } from '@tarakamail/test-fixtures'

import assert from 'node:assert'

const testState = {}

function _set_up() {
  testState.plugin = makePlugin('qmail-deliverable', { register: false })
  testState.connection = makeConnection({ withTxn: true })
}

describe('get_qmd_response resilient failures', function () {
  beforeEach(function () {
    _set_up.call(this)
    testState.plugin.cfg = { main: {} }
    testState.plugin.originalFetch = testState.plugin.fetch
  })

  afterEach(function () {
    testState.plugin.fetch = testState.plugin.originalFetch
  })

  it('rejects on timeout (AbortError)', async function () {
    testState.plugin.fetch = async () => {
      const e = new Error('aborted')
      e.name = 'AbortError'
      throw e
    }

    const res = await testState.plugin.get_qmd_response(
      testState.connection,
      new Address('<user@example.com>'),
    )
    assert.equal(res, undefined)
  })

  it('rejects on non-OK HTTP status', async function () {
    testState.plugin.fetch = async () => ({
      ok: false,
      status: 500,
      headers: {
        entries() {
          return [['content-type', 'text/plain']]
        },
      },
      text: async () => '500',
    })

    const res = await testState.plugin.get_qmd_response(
      testState.connection,
      new Address('<user@example.com>'),
    )
    assert.equal(res, undefined)
  })

  it('rejects on invalid body', async function () {
    testState.plugin.fetch = async () => ({
      ok: true,
      status: 200,
      headers: {
        entries() {
          return [['content-type', 'text/plain']]
        },
      },
      text: async () => 'not-a-number',
    })

    const res = await testState.plugin.get_qmd_response(
      testState.connection,
      new Address('<user@example.com>'),
    )
    assert.equal(res, undefined)
  })
})

describe('hook_queue outbound integration', function () {
  beforeEach(function () {
    _set_up.call(this)
    delete process.env.HARAKA
    testState.plugin.register()
  })

  afterEach(function () {
    delete process.env.HARAKA
  })

  it('routes to outbound sender when queue.wants=outbound', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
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

    testState.connection.transaction.notes.set('queue.wants', 'outbound')

    testState.plugin.hook_queue((code) => {
      assert.equal(code, OK)
      done()
    }, testState.connection)

}))
})
