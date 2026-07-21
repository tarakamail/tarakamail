import { beforeEach, describe, it } from 'vitest'
import { callHook, makeConnection, makePlugin } from '@tarakamail/test-fixtures'

import assert from 'node:assert/strict'

import tlds from '@tarakamail/tld'

const testState = {}

describe('fcrdns: config & setup', () => {
  beforeEach(async () => {
    await tlds.ready
    testState.plugin = makePlugin('fcrdns')
    testState.connection = makeConnection({ withTxn: true })
    await callHook(testState.plugin, 'initialize_fcrdns', testState.connection)
  })

  it('loads', () => {
    assert.ok(testState.plugin)
  })

  describe('initialize_fcrdns', () => {
    it('seeds deterministic result keys', () => {
      testState.plugin.initialize_fcrdns(() => {}, testState.connection)

      const res = testState.connection.results.get('fcrdns')
      assert.ok(Array.isArray(res.fcrdns))
      assert.equal(res.has_rdns, false)
      assert.equal(typeof res.ptr_name_to_ip, 'object')
    })
  })

  describe('load_fcrdns_ini', () => {
    it('loads fcrdns.ini from config/fcrdns.ini', () => {
      testState.plugin.load_fcrdns_ini()
      assert.ok(testState.plugin.cfg)
    })

    it('initializes enabled boolean', () => {
      testState.plugin.load_fcrdns_ini()
      assert.equal(testState.plugin.cfg.reject.no_rdns, false, testState.plugin.cfg)
    })

    it('falls back to plugin.timeout when cfg.main.timeout is NaN', () => {
      const origGet = testState.plugin.config.get.bind(testState.plugin.config)
      testState.plugin.timeout = 45
      testState.plugin.config.get = function (...args) {
        const cfg = origGet(...args)
        cfg.main.timeout = NaN
        return cfg
      }
      try {
        testState.plugin.load_fcrdns_ini()
      } finally {
        testState.plugin.config.get = origGet
      }
      assert.ok(!isNaN(testState.plugin.cfg.main.timeout))
      assert.equal(testState.plugin.cfg.main.timeout, 44)
    })

    it('hot-reload callback re-initialises cfg', () => {
      const origGet = testState.plugin.config.get.bind(testState.plugin.config)
      let hotReloadCb
      testState.plugin.config.get = function (...args) {
        if (args[0] === 'fcrdns.ini') hotReloadCb = args[2]
        return origGet(...args)
      }
      try {
        testState.plugin.load_fcrdns_ini()
      } finally {
        testState.plugin.config.get = origGet
      }
      assert.equal(typeof hotReloadCb, 'function')
      hotReloadCb()
      assert.ok(testState.plugin.cfg)
    })
  })
})
