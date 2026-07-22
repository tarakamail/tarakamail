import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'
import { afterEach, beforeEach, describe, it } from 'vitest'

import { Address } from '@tarakamail/core/address'
import { makeConnection, makePlugin } from '@tarakamail/test-fixtures'

import assert from 'node:assert'

const testState = {}

function _setUp() {
  testState.plugin = makePlugin('qmail-deliverable', { register: false })
  testState.connection = makeConnection({ withTxn: true })
}

describe('get_qmd_response resilient failures', function () {
  beforeEach(function () {
    _setUp.call(this)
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

    const res = await testState.plugin.getQmdResponse(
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

    const res = await testState.plugin.getQmdResponse(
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

    const res = await testState.plugin.getQmdResponse(
      testState.connection,
      new Address('<user@example.com>'),
    )
    assert.equal(res, undefined)
  })
})

describe('hook_queue outbound integration', function () {
  beforeEach(function () {
    _setUp.call(this)
    testState.plugin.register()
  })

  it('routes to outbound sender when queue.wants=outbound', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    testState.plugin.outbound = {
      sendTransEmail: (txn, next) => {
        assert.equal(txn, testState.connection.transaction)
        next(OK)
      },
    }

    testState.connection.transaction.notes.set('queue.wants', 'outbound')

    testState.plugin.hookQueue((code) => {
      assert.equal(code, OK)
      done()
    }, testState.connection)

}))
})
