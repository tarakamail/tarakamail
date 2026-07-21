import { beforeEach, describe, it } from 'vitest'
import { callHook, makeConnection, makePlugin } from '@tarakamail/test-fixtures'

import assert from 'node:assert/strict'

import tlds from '@tarakamail/tld'

const testState = {}

describe('fcrdns: results & headers', () => {
  beforeEach(async () => {
    await tlds.ready
    testState.plugin = makePlugin('fcrdns')
    testState.connection = makeConnection({ withTxn: true })
    await callHook(testState.plugin, 'initialize_fcrdns', testState.connection)
  })

  describe('save_auth_results', () => {
    it('fcrdns fail', () => {
      testState.connection.results.add(testState.plugin, { pass: 'fcrdns' })
      assert.equal(false, testState.plugin.save_auth_results(testState.connection))
    })

    it('fcrdns pass', () => {
      testState.connection.results.push(testState.plugin, { fcrdns: 'example.com' })
      assert.equal(true, testState.plugin.save_auth_results(testState.connection))
    })

    it('iprev=fail when rdns but no fcrdns match', () => {
      testState.connection.results.add(testState.plugin, { has_rdns: true })
      assert.equal(false, testState.plugin.save_auth_results(testState.connection))
    })

    it('maps err to iprev temperror', () => {
      testState.connection.results.add(testState.plugin, { has_rdns: true })
      testState.connection.results.add(testState.plugin, { err: 'ETIMEOUT' })

      const result = testState.plugin.save_auth_results(testState.connection)

      assert.equal(result, false)
    })
  })

  describe('add_message_headers', () => {
    it('handles missing fcrdns results', () => {
      const conn = makeConnection({ withTxn: true })
      testState.plugin.add_message_headers((rc) => assert.equal(rc, undefined), conn)
    })

    it('removes message headers', () => {
      testState.connection.transaction.add_header('X-Haraka-FCrDNS', 'example.com')
      testState.connection.transaction.add_header(
        'X-Haraka-rDNS-OtherIPs',
        '1.2.3.4',
      )

      testState.plugin.add_message_headers((rc, msg) => {
        const fcrdns = testState.connection.transaction.header.get('X-Haraka-FCrDNS')
        const other_ips = testState.connection.transaction.header.get(
          'X-Haraka-rDNS-OtherIPs',
        )
        assert.equal(fcrdns, '')
        assert.equal(other_ips, '')
        assert.equal(rc, undefined)
        assert.equal(msg, undefined)
      }, testState.connection)
    })

    it('adds message headers', () => {
      testState.connection.results.push('fcrdns', { fcrdns: 'mail.example.com' })
      testState.connection.results.push('fcrdns', { fcrdns: 'example.com' })
      testState.connection.results.push('fcrdns', { other_ips: '1.2.3.4' })

      testState.plugin.add_message_headers((rc, msg) => {
        const fcrdns = testState.connection.transaction.header.get('X-Haraka-FCrDNS')
        const other_ips = testState.connection.transaction.header.get(
          'X-Haraka-rDNS-OtherIPs',
        )
        assert.equal(fcrdns, 'mail.example.com example.com')
        assert.equal(other_ips, '1.2.3.4')
        assert.equal(rc, undefined)
        assert.equal(msg, undefined)
      }, testState.connection)
    })
  })
})
