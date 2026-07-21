import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/constants'
import { beforeEach, describe, it } from 'vitest'
import { callHook, makeConnection, makePlugin } from '@tarakamail/test-fixtures'

import assert from 'node:assert/strict'

import constants from '@tarakamail/constants'
import tlds from '@tarakamail/tld'

const testState = {}


describe('fcrdns: validation', () => {
  beforeEach(async () => {
    await tlds.ready
    testState.plugin = makePlugin('fcrdns')
    testState.connection = makeConnection({ withTxn: true })
    await callHook(testState.plugin, 'initialize_fcrdns', testState.connection)
  })

  describe('is_generic_rdns', () => {
    for (const [ip, host, expected] of [
      ['66.128.51.165', 'mail.theartfarm.com', false],
      ['188.34.255.136', 'dsl-188-34-255-136.asretelecom.net', true],
      ['76.121.96.159', 'c-76-121-96-159.hsd1.wa.comcast.net', true],
      ['76.121.96.159', 'c-76-121-96-159.business.wa.comcast.net', false],
      ['192.168.1.1', null, false],
      ['192.168.1.1', 'com', false],
      ['192.168.1.1', '', false],
      ['192.168.1.1', '192.168.1.1', false],
    ]) {
      it(String(host), () => {
        testState.connection.remote.ip = ip
        assert.equal(
          expected,
          testState.plugin.is_generic_rdns(testState.connection, host),
        )
      })
    }
  })

  describe('ptr_compare', () => {
    it('fail', () => {
      testState.connection.remote.ip = '10.1.1.1'
      const iplist = ['10.0.1.1']
      assert.equal(
        false,
        testState.plugin.ptr_compare(iplist, testState.connection, 'foo.example.com'),
      )
    })

    it('pass exact', () => {
      testState.connection.remote.ip = '10.1.1.1'
      const iplist = ['10.1.1.1']
      assert.equal(
        true,
        testState.plugin.ptr_compare(iplist, testState.connection, 'foo.example.com'),
      )
    })

    it('pass net', () => {
      testState.connection.remote.ip = '10.1.1.1'
      const iplist = ['10.1.1.2']
      assert.equal(
        true,
        testState.plugin.ptr_compare(iplist, testState.connection, 'foo.example.com'),
      )
    })

    it('exact match passes and registers results', () => {
      testState.connection.remote.ip = '10.1.2.3'

      const matched = testState.plugin.ptr_compare(
        ['10.1.2.3'],
        testState.connection,
        'mx.example.test',
      )

      assert.equal(matched, true)
      const res = testState.connection.results.get('fcrdns')
      assert.ok(res.fcrdns.includes('mx.example.test'))
    })
  })

  describe('check_fcrdns', () => {
    it('fail, tolerate', () => {
      testState.connection.remote.ip = '10.1.1.1'
      const results = { 'foo.example.com': [] }
      testState.plugin.check_fcrdns(testState.connection, results, (rc, msg) => {
        assert.equal(rc, undefined)
        assert.equal(msg, undefined)
      })
    })

    it('null host', () => {
      testState.connection.remote.ip = '10.1.1.1'
      const results = { 'foo.example.com': ['', null] }
      testState.plugin.check_fcrdns(testState.connection, results, (rc, msg) => {
        assert.equal(rc, undefined)
        assert.equal(msg, undefined)
      })
    })

    it('denies generic_rdns when configured', () => {
      testState.connection.remote.ip = '188.34.255.136'
      testState.plugin.cfg.reject.generic_rdns = true
      const results = { 'dsl-188-34-255-136.asretelecom.net': [] }
      testState.plugin.check_fcrdns(testState.connection, results, (rc, msg) => {
        assert.equal(rc, constants.DENY)
        assert.ok(/generic rDNS/.test(msg))
      })
    })

    it('denies no_fcrdns when configured', () => {
      testState.connection.remote.ip = '10.1.1.1'
      testState.plugin.cfg.reject.no_fcrdns = true
      const results = { 'mail.example.com': ['10.2.2.3'] }
      testState.plugin.check_fcrdns(testState.connection, results, (rc, msg) => {
        assert.equal(rc, constants.DENY)
        assert.equal(msg, 'Sorry, no FCrDNS match found')
      })
    })

    it('detects ptr_multidomain', () => {
      testState.connection.remote.ip = '10.1.1.1'
      const results = {
        'mail.example.com': ['10.1.1.1'],
        'smtp.other.net': ['10.1.1.1'],
      }
      testState.plugin.check_fcrdns(testState.connection, results, () => {})
      assert.equal(testState.connection.results.store.fcrdns.ptr_multidomain, true)
    })

    it('does NOT set ptr_name_has_ips when PTR has no IPs', () => {
      testState.connection.remote.ip = '10.1.1.1'
      const results = { 'foo.example.com': [] }
      testState.plugin.check_fcrdns(testState.connection, results, () => {})
      assert.equal(testState.connection.results.store.fcrdns.ptr_name_has_ips, false)
    })

    it('sets ptr_name_has_ips true when PTR has IPs', () => {
      testState.connection.remote.ip = '10.1.1.1'
      const results = { 'foo.example.com': ['10.1.1.1'] }
      testState.plugin.check_fcrdns(testState.connection, results, () => {})
      assert.equal(testState.connection.results.store.fcrdns.ptr_name_has_ips, true)
    })

    it('tracks generic_rdns decision separately', () => {
      testState.connection.remote.ip = '188.34.255.136'
      const results = { 'dsl-188-34-255-136.asretelecom.net': ['1.2.3.4'] }
      testState.plugin.check_fcrdns(testState.connection, results, () => {})
      assert.equal(testState.connection.results.store.fcrdns.generic_rdns, true)
    })
  })
})
