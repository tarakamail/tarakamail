import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest'

import { setup } from './helpers'

import fixtures from '@tarakamail/test-fixtures'
import dnsConfig from '@tarakamail/core/net/dns-config'
import netUtils from '@tarakamail/core/net'
import dns from 'node:dns'


const { callHook, assertCont, assertDeny, assertResult } = fixtures

describe('forward_dns', () => {
  let plugin, connection, fakeDns, restoreDns

  beforeAll(async () => {
    fakeDns = await fixtures.dns.start({
      'b.resolvers.level3.net': { a: ['4.2.2.2'] },
      'mail.example.com': { a: ['198.51.100.10'] },
      'sub.example.com': { a: ['198.51.100.10'] },
      'timeout.example': { drop: true },
      'broken.example': { rcode: 'SERVFAIL' },
    })
    restoreDns = fakeDns.patch(dnsConfig)
  })

  afterAll(async () => {
    restoreDns()
    await fakeDns.close()
  })

  beforeEach(async () => {
    ;({ plugin, connection } = await setup())
    plugin.cfg.check.forwardDns = true
    plugin.cfg.check.validHostname = true
  })

  it('passes when helo resolves to the connecting IP', async () => {
    connection.remote.ip = '4.2.2.2'
    connection.results.add(plugin, { pass: 'valid_hostname' })
    plugin.cfg.reject.forwardDns = true
    const r = await callHook(plugin, 'forward_dns', connection, 'b.resolvers.level3.net')
    assertCont(r)
    assertResult(connection, plugin, 'pass', 'forward_dns')
  })

  it('fails (no reject) when helo resolves but not to connecting IP', async () => {
    connection.remote.ip = '66.128.51.163'
    connection.results.add(plugin, { pass: 'valid_hostname' })
    plugin.cfg.reject.forwardDns = false
    const r = await callHook(plugin, 'forward_dns', connection, 'mail.example.com')
    assertCont(r)
    assertResult(connection, plugin, 'fail', /forward_dns/)
  })

  it('DENYs when no forward DNS match and reject=true', async () => {
    connection.remote.ip = '66.128.51.163'
    connection.results.add(plugin, { pass: 'valid_hostname' })
    plugin.cfg.reject.forwardDns = true
    const r = await callHook(plugin, 'forward_dns', connection, 'mail.example.com')
    assertDeny(r, /no forward DNS match/, DENY)
  })

  it('passes via org-domain fallback when rDNS shares organizational domain', async () => {
    connection.remote.ip = '66.128.51.163'
    connection.remote.host = 'sub.example.com'
    connection.results.add(plugin, { pass: 'valid_hostname' })
    connection.results.add(plugin, { pass: 'rdns_match' })
    const r = await callHook(plugin, 'forward_dns', connection, 'mail.example.com')
    assertCont(r)
    assertResult(connection, plugin, 'pass', 'forward_dns(domain)')
  })

  it('fails (no IP match) when rDNS passed but org domains differ', async () => {
    connection.remote.ip = '66.128.51.163'
    connection.remote.host = 'host.other.example'
    connection.results.add(plugin, { pass: 'valid_hostname' })
    connection.results.add(plugin, { pass: 'rdns_match' })
    plugin.cfg.reject.forwardDns = false
    const r = await callHook(plugin, 'forward_dns', connection, 'mail.example.com')
    assertCont(r)
    assertResult(connection, plugin, 'fail', 'forward_dns(no IP match)')
  })

  it('errs and continues when valid_hostname check is disabled', async () => {
    plugin.cfg.check.validHostname = false
    const r = await callHook(plugin, 'forward_dns', connection, 'host.example.com')
    assertCont(r)
    assertResult(connection, plugin, 'err', /valid_hostname disabled/)
  })

  it('skips when helo is an IP literal', async () => {
    const r = await callHook(plugin, 'forward_dns', connection, '[192.0.2.1]')
    assertCont(r)
    assertResult(connection, plugin, 'skip', 'forward_dns(literal)')
  })

  it('fails when prior valid_hostname did not pass', async () => {
    plugin.cfg.reject.forwardDns = false
    const r = await callHook(plugin, 'forward_dns', connection, 'host.example.com')
    assertCont(r)
    assertResult(connection, plugin, 'fail', 'forward_dns(invalid_hostname)')
  })

  it('DENYs invalid hostname when reject is on', async () => {
    plugin.cfg.reject.forwardDns = true
    const r = await callHook(plugin, 'forward_dns', connection, 'host.example.com')
    assertDeny(r, /Invalid HELO host/, DENY)
  })

  it('records fail(no ips) when DNS has no A records for hostname', async () => {
    connection.results.add(plugin, { pass: 'valid_hostname' })
    const r = await callHook(plugin, 'forward_dns', connection, 'nx.example.com')
    assertCont(r)
    assertResult(connection, plugin, 'fail', 'forward_dns(no ips)')
  })

  it('records fail(no ips), not an errored code, on DNS SERVFAIL', async () => {
    connection.results.add(plugin, { pass: 'valid_hostname' })
    const r = await callHook(plugin, 'forward_dns', connection, 'broken.example')
    assertCont(r)
    assertResult(connection, plugin, 'fail', 'forward_dns(no ips)')
  })

  it('DENYSOFTs on a TIMEOUT surfaced by getHostIPs', async () => {
    // proves the full chain: getHostIPs ({addrs:[], errors:[TIMEOUT]}) ->
    // get_a_records (rethrow fatal) -> forward_dns (TIMEOUT -> DENYSOFT)


    const orig = netUtils.getHostIPs
    netUtils.getHostIPs = async () => ({
      addrs: [],
      errors: [Object.assign(new Error('timed out'), { code: dns.TIMEOUT })],
    })
    plugin.cfg.reject.forwardDns = true
    connection.results.add(plugin, { pass: 'valid_hostname' })
    try {
      const r = await callHook(plugin, 'forward_dns', connection, 'mail.example.com')
      assertDeny(r, /DNS timeout/, DENYSOFT)
    } finally {
      netUtils.getHostIPs = orig
    }
  })

  describe('catch branches (via monkey-patched get_a_records)', () => {

    let origGetA

    beforeEach(() => {
      origGetA = plugin.getARecords
      connection.results.add(plugin, { pass: 'valid_hostname' })
    })

    function restore() {
      plugin.getARecords = origGetA
    }

    it('DENYSOFTs on TIMEOUT when reject=true', async () => {
      plugin.cfg.reject.forwardDns = true
      plugin.getARecords = async () => {
        throw Object.assign(new Error('boom'), { code: dns.TIMEOUT })
      }
      try {
        const r = await callHook(plugin, 'forward_dns', connection, 'mail.example.com')
        assertDeny(r, /DNS timeout/, DENYSOFT)
      } finally {
        restore()
      }
    })

    it('records err with emit_log_level=warn on unknown error codes', async () => {
      plugin.getARecords = async () => {
        throw Object.assign(new Error('weird'), { code: 'EWEIRD' })
      }
      try {
        const r = await callHook(plugin, 'forward_dns', connection, 'mail.example.com')
        assertCont(r)
        assertResult(connection, plugin, 'err', /forward_dns/)
      } finally {
        restore()
      }
    })

    it('records fail when get_a_records resolves to a falsy value', async () => {
      plugin.getARecords = async () => null
      try {
        const r = await callHook(plugin, 'forward_dns', connection, 'mail.example.com')
        assertCont(r)
        assertResult(connection, plugin, 'fail', /forward_dns\(no ips\)/)
      } finally {
        restore()
      }
    })
  })
})
