import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/constants'
import { beforeEach, describe, it } from 'vitest'
import { promises as dnsPromises } from 'node:dns'

import assert from 'node:assert/strict'
import dns from 'node:dns'

import constants from '@tarakamail/constants'
import net_utils from '@tarakamail/net-utils'
import tlds from '@tarakamail/tld'




const testState = {}

import {
  assertResult,
  callHook,
  makeConnection,
  makePlugin,
} from '@tarakamail/test-fixtures'

describe('fcrdns: dns & ptr resolution', () => {
  beforeEach(async () => {
    await tlds.ready
    testState.plugin = makePlugin('fcrdns')
    testState.connection = makeConnection({ withTxn: true })
    await callHook(testState.plugin, 'initialize_fcrdns', testState.connection)
  })

  describe('do_dns_lookups', () => {
    const testIps = {
      '8.8.4.4': 'dns.google',
      '2001:4860:4860::8844': 'dns.google',
      '4.2.2.2': 'level3.net',
      '1.1.1.1': 'one.one',
    }

    for (const ip of Object.keys(testIps)) {
      it(`looks up ${ip}`, { timeout: 5000 }, async () => {
        testState.connection.remote.ip = ip

        await new Promise((resolve) => {
          testState.plugin.do_dns_lookups((rc, msg) => {
            const res = testState.connection.results.get('fcrdns')
            assert.ok(new RegExp(testIps[ip]).test(res.fcrdns[0]))
            assert.equal(rc, undefined)
            assert.equal(msg, undefined)
            resolve()
          }, testState.connection)
        })
      })
    }

    it('skips private IPs', async () => {
      testState.connection.remote.is_private = true
      await callHook(testState.plugin, 'do_dns_lookups', testState.connection)
      assertResult(testState.connection, testState.plugin, 'skip', 'private_ip')
    })

    it('catch block calls handle_ptr_error on resolver failure', async () => {

      const origReverse = dnsPromises.Resolver.prototype.reverse
      dnsPromises.Resolver.prototype.reverse = async () => {
        throw Object.assign(new Error('nxdomain'), { code: 'ENOTFOUND' })
      }
      try {
        const { rc } = await callHook(
          testState.plugin,
          'do_dns_lookups',
          testState.connection,
        )
        assert.equal(rc, undefined) // reject.no_rdns is false by default
      } finally {
        dnsPromises.Resolver.prototype.reverse = origReverse
      }
    })

    it('timer fires and denies when reject.no_rdns is true', async () => {

      const origReverse = dnsPromises.Resolver.prototype.reverse
      dnsPromises.Resolver.prototype.reverse = () => new Promise(() => {}) // never resolves
      testState.plugin.cfg.main.timeout = 1 // timeoutMs = (1-1)*1000 = 0 → fires immediately
      testState.plugin.cfg.reject.no_rdns = true
      try {
        const { rc } = await callHook(
          testState.plugin,
          'do_dns_lookups',
          testState.connection,
        )
        assert.equal(rc, constants.DENYSOFT)
      } finally {
        dnsPromises.Resolver.prototype.reverse = origReverse
      }
      assertResult(testState.connection, testState.plugin, 'err', 'timeout')
    })

    it('timer fires without deny when whitelisted', async () => {

      const origReverse = dnsPromises.Resolver.prototype.reverse
      dnsPromises.Resolver.prototype.reverse = () => new Promise(() => {}) // never resolves
      testState.plugin.cfg.main.timeout = 1 // timeoutMs = 0 → fires immediately
      testState.plugin.cfg.reject.no_rdns = true
      testState.connection.notes.rdns_access = 'white'
      try {
        const { rc } = await callHook(
          testState.plugin,
          'do_dns_lookups',
          testState.connection,
        )
        assert.equal(rc, undefined)
      } finally {
        dnsPromises.Resolver.prototype.reverse = origReverse
      }
    })

    it('timer fires without deny when reject.no_rdns is false', async () => {

      const origReverse = dnsPromises.Resolver.prototype.reverse
      dnsPromises.Resolver.prototype.reverse = () => new Promise(() => {}) // never resolves
      testState.plugin.cfg.main.timeout = 1 // timeoutMs = 0 → fires immediately
      testState.plugin.cfg.reject.no_rdns = false
      try {
        const { rc } = await callHook(
          testState.plugin,
          'do_dns_lookups',
          testState.connection,
        )
        assert.equal(rc, undefined)
      } finally {
        dnsPromises.Resolver.prototype.reverse = origReverse
      }
      assertResult(testState.connection, testState.plugin, 'err', 'timeout')
    })
  })

  describe('resolve_ptr_names', () => {
    const validCases = ['mail.theartfarm.com', 'smtp.gmail.com']

    for (const c of validCases) {
      it(`gets IPs for ${c}`, { timeout: 5000 }, async () => {
        const ptr_names = [c]
        await new Promise((resolve) => {
          testState.plugin.resolve_ptr_names(ptr_names, testState.connection, () => {
            assert.ok(
              testState.connection.results.store.fcrdns.ptr_name_to_ip[c].length,
            )
            assert.equal(
              testState.connection.results.store.fcrdns.ptr_name_has_ips,
              true,
            )
            resolve()
          })
        })
      })
    }

    it('ignores invalid host names', async () => {
      const ptr_names = ['mail.invalid']
      await new Promise((resolve) => {
        testState.plugin.resolve_ptr_names(ptr_names, testState.connection, () => {
          assert.equal(testState.connection.results.store.fcrdns.other_ips.length, 0)
          resolve()
        })
      })
    })

    it('denies invalid TLD when reject.invalid_tld is true', async () => {
      testState.plugin.cfg.reject.invalid_tld = true
      testState.connection.remote.ip = '1.2.3.4'
      let rc, msg
      await testState.plugin.resolve_ptr_names(
        ['bad.invalid'],
        testState.connection,
        (r, m) => {
          rc = r
          msg = m
        },
      )
      assert.equal(rc, constants.DENY)
      assert.match(msg, /invalid TLD/)
    })

    it('populates invalid_tlds with offending PTR names (C1)', async () => {
      testState.plugin.cfg.reject.invalid_tld = false
      testState.connection.remote.ip = '1.2.3.4'
      await testState.plugin.resolve_ptr_names(
        ['bad.invalid'],
        testState.connection,
        () => {},
      )
      assert.deepEqual(testState.connection.results.store.fcrdns.invalid_tlds, [
        'bad.invalid',
      ])
    })

    it('skips DENY for whitelisted connections with invalid TLD', async () => {
      testState.plugin.cfg.reject.invalid_tld = true
      testState.connection.remote.ip = '1.2.3.4'
      testState.connection.notes.rdns_access = 'white'
      let rc
      await testState.plugin.resolve_ptr_names(
        ['bad.invalid'],
        testState.connection,
        (r) => {
          rc = r
        },
      )
      assert.equal(rc, undefined)
    })

    it('skips DENY for private IPs with invalid TLD', async () => {
      testState.plugin.cfg.reject.invalid_tld = true
      testState.connection.remote.ip = '10.0.0.1'
      let rc
      await testState.plugin.resolve_ptr_names(
        ['bad.invalid'],
        testState.connection,
        (r) => {
          rc = r
        },
      )
      assert.equal(rc, undefined)
    })

    it('records fail when forward lookup returns no IPs', async () => {
      const origGetHostIPs = net_utils.getHostIPs
      net_utils.getHostIPs = async () => ({ addrs: [], errors: [] })
      try {
        await testState.plugin.resolve_ptr_names(
          ['mail.example.com'],
          testState.connection,
          () => {},
        )
      } finally {
        net_utils.getHostIPs = origGetHostIPs
      }
      assertResult(testState.connection, testState.plugin, 'fail', /ptr_valid/)
    })
  })

  describe('handle_ptr_error', () => {
    for (const [code, reject, expected] of [
      [dns.NOTFOUND, false, undefined],
      [dns.NOTFOUND, true, constants.DENY],
      ['fake', false, undefined],
      ['fake', true, constants.DENYSOFT],
    ]) {
      it(`${code} reject=${reject}`, () => {
        const err = new Error('test')
        err.code = code
        testState.plugin.cfg.reject.no_rdns = reject
        testState.plugin.handle_ptr_error(testState.connection, err, (rc) =>
          assert.equal(rc, expected),
        )
      })
    }

    it('whitelisted skips reject', () => {
      const err = new Error('test')
      err.code = dns.NOTFOUND
      testState.plugin.cfg.reject.no_rdns = true
      testState.connection.notes.rdns_access = 'white'
      testState.plugin.handle_ptr_error(testState.connection, err, (rc) =>
        assert.equal(rc, undefined),
      )
    })

    it('stores err for unknown DNS failures', () => {
      const err = new Error('boom')
      err.code = 'ETIMEOUT'
      testState.plugin.cfg.reject.no_rdns = false

      testState.plugin.handle_ptr_error(testState.connection, err, (rc, msg) => {
        assert.equal(rc, undefined)
        assert.equal(msg, undefined)
      })

      const res = testState.connection.results.get('fcrdns')
      if (Array.isArray(res.err)) {
        assert.ok(res.err.includes('ETIMEOUT'))
        return
      }
      assert.equal(res.err, 'ETIMEOUT')
    })

    it('denies no-rdns when configured', () => {
      testState.plugin.cfg.reject.no_rdns = true

      const err = new Error('missing')
      err.code = dns.NOTFOUND

      testState.plugin.handle_ptr_error(testState.connection, err, (rc) => {
        assert.equal(rc, constants.DENY)
      })
    })
  })
})
