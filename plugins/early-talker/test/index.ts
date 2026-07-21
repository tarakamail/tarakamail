import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/constants'
import { beforeEach, describe, it } from 'vitest'

import { callHook, makeConnection, makePlugin } from '@tarakamail/test-fixtures'

import assert from 'node:assert'

const testState = {}

const _set_up = () => {
  testState.plugin = makePlugin('early_talker', { register: false })
  testState.plugin.cfg = { main: { reject: true } }

  testState.connection = makeConnection()
}

describe('early_talker', () => {
  beforeEach(_set_up)

  it('no config', async () => {
    const { rc, msg } = await callHook(
      testState.plugin,
      'early_talker',
      testState.connection,
    )
    assert.equal(rc, undefined)
    assert.equal(msg, undefined)
  })

  it('relaying', async () => {
    testState.plugin.pause = 1
    testState.connection.relaying = true
    await new Promise((resolve) => {
      testState.plugin.early_talker((rc, msg) => {
        assert.equal(rc, undefined)
        assert.equal(msg, undefined)
        resolve()
      }, testState.connection)
    })
  })

  it('is an early talker', async () => {
    const beforeAll = Date.now()
    testState.plugin.pause = 1001
    testState.connection.early_talker = true
    const { rc, msg } = await callHook(
      testState.plugin,
      'early_talker',
      testState.connection,
    )
    assert.ok(Date.now() >= beforeAll + 1000)
    assert.equal(rc, DENYDISCONNECT)
    assert.equal(msg, 'You talk too soon')
  })

  it('is an early talker, reject=false', async () => {
    const beforeAll = Date.now()
    testState.plugin.pause = 1001
    testState.plugin.cfg.main.reject = false
    testState.connection.early_talker = true
    const { rc, msg } = await callHook(
      testState.plugin,
      'early_talker',
      testState.connection,
    )
    assert.ok(Date.now() >= beforeAll + 1000)
    assert.equal(undefined, rc)
    assert.equal(undefined, msg)
    assert.ok(testState.connection.results.has('early_talker', 'fail', 'early'))
  })

  it('relay whitelisted ip', async () => {
    testState.plugin.pause = 1000
    testState.plugin.whitelist = testState.plugin.load_ip_list(['127.0.0.1'])
    testState.connection.remote.ip = '127.0.0.1'
    testState.connection.early_talker = true
    const { rc, msg } = await callHook(
      testState.plugin,
      'early_talker',
      testState.connection,
    )
    assert.equal(undefined, rc)
    assert.equal(undefined, msg)
    assert.ok(testState.connection.results.has('early_talker', 'skip', 'whitelist'))
  })

  it('relay whitelisted subnet', async () => {
    testState.plugin.pause = 1000
    testState.plugin.whitelist = testState.plugin.load_ip_list(['127.0.0.0/16'])
    testState.connection.remote.ip = '127.0.0.88'
    testState.connection.early_talker = true
    await new Promise((resolve) => {
      testState.plugin.early_talker((rc, msg) => {
        assert.equal(undefined, rc)
        assert.equal(undefined, msg)
        assert.ok(
          testState.connection.results.has('early_talker', 'skip', 'whitelist'),
        )
        resolve()
      }, testState.connection)
    })
  })

  it('relay good senders', async () => {
    testState.plugin.pause = 1000
    testState.connection.results.add('karma', { good: 10 })
    testState.connection.early_talker = true
    const { rc, msg } = await callHook(
      testState.plugin,
      'early_talker',
      testState.connection,
    )
    assert.equal(undefined, rc)
    assert.equal(undefined, msg)
    assert.ok(testState.connection.results.has('early_talker', 'skip', '+karma'))
  })

  it('test loading ip list', () => {
    const whitelist = testState.plugin.load_ip_list([
      '123.123.123.123',
      '127.0.0.0/16',
    ])
    assert.equal(whitelist[0][1], 32)
    assert.equal(whitelist[1][1], 16)
  })

  it('load_config handles a missing [ip_whitelist] section (C1)', () => {
    // simulate a minimal config that omits the [ip_whitelist] section
    testState.plugin.config.get = () => ({ main: { pause: 5 } })
    assert.doesNotThrow(() => testState.plugin.load_config())
    assert.deepEqual(testState.plugin.whitelist, [])
  })

  it('load_config resets testState.pause when main.pause is removed (C2)', () => {
    testState.plugin.config.get = () => ({ main: { pause: 5 }, ip_whitelist: {} })
    testState.plugin.load_config()
    assert.equal(testState.plugin.pause, 5000)

    testState.plugin.config.get = () => ({ main: {}, ip_whitelist: {} })
    testState.plugin.load_config()
    assert.equal(testState.plugin.pause, undefined)
  })
})
