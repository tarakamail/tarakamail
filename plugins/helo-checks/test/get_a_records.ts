import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest'

import { setup } from './_setup'
import assert from 'node:assert/strict'

import fixtures from '@tarakamail/test-fixtures'
import dns_config from '@tarakamail/net-utils/dns-config'
import net_utils from '@tarakamail/net-utils'


describe('get_a_records', () => {
  let plugin, fakeDns, restoreDns

  beforeAll(async () => {
    fakeDns = await fixtures.dns.start({
      'mail.example.com': { a: ['198.51.100.10'] },
      'six.example.com': { aaaa: ['2001:db8::1'] },
      'broken.example': { rcode: 'SERVFAIL' },
    })
    restoreDns = fakeDns.patch(dns_config)
  })

  afterAll(async () => {
    restoreDns()
    await fakeDns.close()
  })

  beforeEach(async () => {
    ;({ plugin } = await setup())
  })

  it('throws NOTFOUND for a single-label hostname (no dot)', async () => {
    await assert.rejects(() => plugin.get_a_records('localhost'), {
      message: 'invalid hostname',
    })
  })

  it('resolves a host with A records', async () => {
    const ips = await plugin.get_a_records('mail.example.com')
    assert.ok(ips.includes('198.51.100.10'))
  })

  it('resolves a host with AAAA records', async () => {
    const ips = await plugin.get_a_records('six.example.com')
    assert.ok(ips.some((ip) => ip.includes(':')))
  })

  it('returns [] for a host that only yields tolerated DNS failures', async () => {
    // broken.example -> SERVFAIL, a tolerated "no forward DNS" code
    const ips = await plugin.get_a_records('broken.example')
    assert.deepEqual(ips, [])
  })

  it('rethrows a fatal lookup error (with its code) when no addrs found', async () => {

    const original = net_utils.getHostIPs
    net_utils.getHostIPs = async () => ({
      addrs: [],
      errors: [Object.assign(new Error('quirky'), { code: 'EFOO' })],
    })
    try {
      await assert.rejects(() => plugin.get_a_records('mail.example.com'), {
        code: 'EFOO',
      })
    } finally {
      net_utils.getHostIPs = original
    }
  })

  it('appends a trailing dot to bypass /etc/resolv.conf search', async () => {

    const original = net_utils.getHostIPs
    const seen = []
    net_utils.getHostIPs = async (host) => {
      seen.push(host)
      return { addrs: ['198.51.100.10'], errors: [] }
    }
    try {
      await plugin.get_a_records('mail.example.com') // undotted -> dot added
      await plugin.get_a_records('already.example.') // dotted -> left as-is
    } finally {
      net_utils.getHostIPs = original
    }
    assert.deepEqual(seen, ['mail.example.com.', 'already.example.'])
  })
})
