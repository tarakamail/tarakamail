import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest'

import { setup } from './_setup'
import assert from 'node:assert/strict'

import fixtures from '@tarakamail/test-fixtures'
import dnsConfig from '@tarakamail/net-utils/dns-config'
import netUtils from '@tarakamail/net-utils'


describe('get_a_records', () => {
  let plugin, fakeDns, restoreDns

  beforeAll(async () => {
    fakeDns = await fixtures.dns.start({
      'mail.example.com': { a: ['198.51.100.10'] },
      'six.example.com': { aaaa: ['2001:db8::1'] },
      'broken.example': { rcode: 'SERVFAIL' },
    })
    restoreDns = fakeDns.patch(dnsConfig)
  })

  afterAll(async () => {
    restoreDns()
    await fakeDns.close()
  })

  beforeEach(async () => {
    ;({ plugin } = await setup())
  })

  it('throws NOTFOUND for a single-label hostname (no dot)', async () => {
    await assert.rejects(() => plugin.getARecords('localhost'), {
      message: 'invalid hostname',
    })
  })

  it('resolves a host with A records', async () => {
    const ips = await plugin.getARecords('mail.example.com')
    assert.ok(ips.includes('198.51.100.10'))
  })

  it('resolves a host with AAAA records', async () => {
    const ips = await plugin.getARecords('six.example.com')
    assert.ok(ips.some((ip) => ip.includes(':')))
  })

  it('returns [] for a host that only yields tolerated DNS failures', async () => {
    // broken.example -> SERVFAIL, a tolerated "no forward DNS" code
    const ips = await plugin.getARecords('broken.example')
    assert.deepEqual(ips, [])
  })

  it('rethrows a fatal lookup error (with its code) when no addrs found', async () => {

    const original = netUtils.getHostIPs
    netUtils.getHostIPs = async () => ({
      addrs: [],
      errors: [Object.assign(new Error('quirky'), { code: 'EFOO' })],
    })
    try {
      await assert.rejects(() => plugin.getARecords('mail.example.com'), {
        code: 'EFOO',
      })
    } finally {
      netUtils.getHostIPs = original
    }
  })

  it('appends a trailing dot to bypass /etc/resolv.conf search', async () => {

    const original = netUtils.getHostIPs
    const seen = []
    netUtils.getHostIPs = async (host) => {
      seen.push(host)
      return { addrs: ['198.51.100.10'], errors: [] }
    }
    try {
      await plugin.getARecords('mail.example.com') // undotted -> dot added
      await plugin.getARecords('already.example.') // dotted -> left as-is
    } finally {
      netUtils.getHostIPs = original
    }
    assert.deepEqual(seen, ['mail.example.com.', 'already.example.'])
  })
})
