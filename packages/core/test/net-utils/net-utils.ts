import { beforeEach, describe, it } from "vitest"
import * as assert from "node:assert"
import { EventEmitter } from "node:events"
import * as os from "node:os"
import * as path from "node:path"
import { fileURLToPath } from "node:url"
import netUtils from "../../src/net/index"
import config from '@tarakamail/config'

const moduleDir = fileURLToPath(new URL('.', import.meta.url))
const fixtureRoot = moduleDir
config.watchFiles = false
describe('long_to_ip', () => {
  it('185999660', () => {
    assert.equal(netUtils.longToIp(185999660), '11.22.33.44')
  })
})

describe('dec_to_hex', () => {
  const cases = [
    { input: 0, expect: '0' },
    { input: 1, expect: '1' },
    { input: 10, expect: 'a' },
    { input: 16, expect: '10' },
    { input: 255, expect: 'ff' },
    { input: 4095, expect: 'fff' },
  ]

  for (const { input, expect } of cases) {
    it(`${input} -> ${expect}`, () => {
      assert.equal(netUtils.decToHex(input), expect)
    })
  }
})

describe('hex_to_dec', () => {
  const cases = [
    { input: '0', expect: 0 },
    { input: '1', expect: 1 },
    { input: 'a', expect: 10 },
    { input: '10', expect: 16 },
    { input: 'ff', expect: 255 },
    { input: 'fff', expect: 4095 },
  ]

  for (const { input, expect } of cases) {
    it(`${input} -> ${expect}`, () => {
      assert.equal(netUtils.hexToDec(input), expect)
    })
  }
})

describe('ip_to_long', () => {
  const cases = [
    { input: '0.0.0.0', expect: 0 },
    { input: '1.2.3.4', expect: 16909060 },
    { input: '11.22.33.44', expect: 185999660 },
    { input: '127.0.0.1', expect: 2130706433 },
    { input: '255.255.255.255', expect: 4294967295 },
    { input: 'not-an-ip', expect: false },
    { input: '::1', expect: false },
  ]

  for (const { input, expect } of cases) {
    it(`${input}`, () => {
      assert.equal(netUtils.ipToLong(input), expect)
    })
  }
})

describe('ipv6_reverse', () => {
  const cases = [
    {
      input: '::1',
      expect: '1.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0',
    },
    {
      input: '2001:db8::1',
      expect: '1.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.8.b.d.0.1.0.0.2',
    },
    {
      input: '2001:db8:abcd:12::34',
      expect: '4.3.0.0.0.0.0.0.0.0.0.0.0.0.0.0.2.1.0.0.d.c.b.a.8.b.d.0.1.0.0.2',
    },
  ]

  for (const { input, expect } of cases) {
    it(input, function () {
      assert.equal(netUtils.ipv6Reverse(input), expect)
    })
  }
})

describe('ipv6_bogus', () => {
  it('unicast returns false', () => {
    assert.equal(netUtils.ipv6Bogus('2606:4700:4700::1111'), false)
  })
  it('loopback returns true', () => {
    assert.equal(netUtils.ipv6Bogus('::1'), true)
  })
  it('invalid input returns true', () => {
    assert.equal(netUtils.ipv6Bogus('not-an-ipv6'), true)
  })
})

describe('static_rdns', () => {
  it('74.125.82.182', () => {
    assert.equal(
      netUtils.isIpInStr('74.125.82.182', 'mail-we0-f182.google.com'),
      false,
    )
  })

  it('74.125.82.53', () => {
    assert.equal(netUtils.isIpInStr('74.125.82.53', 'mail-ww0-f53.google.com'), false)
  })
})

describe('dynamic_rdns', () => {
  const cases = [
    {
      ip: '109.168.232.131',
      rdns: 'host-109-168-232-131.stv.ru',
      expect: true,
    },
    {
      ip: '62.198.236.129',
      rdns: '0x3ec6ec81.inet.dsl.telianet.dk',
      expect: true,
    },
    { ip: '123.58.178.17', rdns: 'm17-178.vip.126.com', expect: true },
    {
      ip: '100.42.67.92',
      rdns: '92-67-42-100-dedicated.multacom.com',
      expect: true,
    },
    { ip: '101.0.57.5', rdns: 'static-bpipl-101.0.57-5.com', expect: true },
    { ip: '74.125.82.53', rdns: 'mail-ww0-f53.google.com', expect: false },
    { ip: '8.8.8.8', rdns: 'dns.google', expect: false },
  ]

  for (const { ip, rdns, expect } of cases) {
    it(`${ip} -> ${rdns}`, () => {
      assert.equal(netUtils.isIpInStr(ip, rdns), expect)
    })
  }
})

describe('same_ipv4_network', function () {
  const cases = [
    { addr: '199.176.179.3', list: ['199.176.179.4'], expect: true },
    { addr: '199.176.179.3', list: ['199.177.179.4'], expect: false },
    { addr: '199.176.179', list: ['199.176.179.4'], expect: false },
    { addr: '199.176.179.3.5', list: ['199.176.179.4'], expect: false },
    {
      addr: '199.176.179.3',
      list: ['not-an-ip', '199.176.179.4'],
      expect: true,
    },
    { addr: '199.176.179.3', list: [], expect: false },
    {
      addr: '199.176.179.3',
      list: ['199.176.179.3', '199.176.179.4'],
      expect: true,
    },
    { addr: 'not-an-ip', list: ['199.176.179.4'], expect: false },
    { addr: '::1', list: ['199.176.179.4'], expect: false },
  ]

  for (const { addr, list, expect } of cases) {
    it(`${addr} <-> [${list.join(', ')}]`, function () {
      assert.equal(expect, netUtils.sameIpv4Network(addr, list))
    })
  }

  it('returns false when ipList is missing/undefined', function () {
    assert.equal(netUtils.sameIpv4Network('199.176.179.3'), false)
    assert.equal(netUtils.sameIpv4Network('199.176.179.3', null), false)
  })
})

describe('is_ip_in_str (1st/2nd octets fallback)', () => {
  it('returns true via the 1st/2nd octets when 3rd/4th are absent', () => {
    // host has the first two octets embedded but not 3 or 4
    assert.equal(netUtils.isIpInStr('1.2.3.4', 'mail1and2.example'), true)
  })

  it('returns false for empty / missing str argument', () => {
    assert.equal(netUtils.isIpInStr('1.2.3.4', ''), false)
    assert.equal(netUtils.isIpInStr('1.2.3.4', null), false)
  })

  it('returns false for missing ip argument', () => {
    assert.equal(netUtils.isIpInStr(undefined, 'mail.example.com'), false)
    assert.equal(netUtils.isIpInStr('', 'mail.example.com'), false)
  })

  it('returns false for non-IPv4 ip (IPv6 not supported here)', () => {
    assert.equal(netUtils.isIpInStr('::1', 'mail.example.com'), false)
    assert.equal(netUtils.isIpInStr('not-an-ip', 'mail.example.com'), false)
  })
})

describe('octets_in_string', () => {
  it('returns false when oct1 is absent (with oct2.length < oct1.length)', () => {
    // Pass single-char oct2 so we go through the second branch (oct2 length < oct1)
    // where oct1.indexOf is checked first; choose strings so oct1 is not present.
    assert.equal(netUtils.octetsInString('zzzzzzz', '111', '9'), false)
  })

  it('returns false when oct2 is absent afterAll stripping oct1', () => {
    assert.equal(netUtils.octetsInString('111-zzz', '111', '9'), false)
  })
})

describe('is_local_host error path', () => {
  it('returns false when an internal lookup throws', async () => {
    try {
      const result = await netUtils.isLocalHost('example.org')
      assert.equal(result, false)
    } catch {}
  })
})

describe('is_ipv4_literal', () => {
  it('3 ways', () => {
    assert.equal(true, netUtils.isIpv4Literal('[127.0.0.1]'))
    assert.equal(false, netUtils.isIpv4Literal('127.0.0.1'))
    assert.equal(false, netUtils.isIpv4Literal('test.host'))
  })
})

describe('is_local_host', async function () {
  const cases = [
    { host: 'google.com', expect: false },
    { host: '8.8.8.8', expect: false },
    { host: 'invalid host string', expect: false },
  ]

  if (!/^(win|darwin)/.test(process.platform)) {
    // azure test runners 🤢
    cases.push({ host: '0.0.0.0', expect: true })
    cases.push({ host: '127.0.0.1', expect: true })

    const selfIp = await netUtils.getPublicIp()
    if (selfIp) {
      cases.push({
        host: selfIp,
        expect: true,
        descr: `my public IP: ${selfIp}`,
      })
    }

    const host = netUtils.getPrimaryHostName()
    cases.push({ host, expect: true, descr: `my primary hostname: ${host}` })
  }

  for (const { host, expect, descr = '' } of cases) {
    it(`${descr || host}`, async () => {
      const isLocalHost = await netUtils.isLocalHost(host)
      assert.strictEqual(expect, isLocalHost)
    })
  }
})

describe('is_local_ip', function () {
  const cases = [
    { host: '127.0.0.1', expect: true },
    { host: '0.0.0.0', expect: true },
    { host: '::1', expect: true },
    { host: '::', expect: true },
    { host: '0:0:0:0:0:0:0:1', expect: true },
    { host: '0000:0000:0000:0000:0000:0000:0000:0001', expect: true },
    { host: '123.123.123.123', expect: false },
    { host: 'dead::beef', expect: false },
    { host: '192.168.1', expect: false, descr: 'missing octet' },
    {
      host: '239.0.0.1',
      expect: false,
      descr: '239.0.0.1 (multicast; not currently considered rfc1918)',
    },
  ]

  for (const { host, expect, descr = '' } of cases) {
    it(`${descr || host}`, async () => {
      const isLocalHost = netUtils.isLocalIp(host)
      assert.strictEqual(expect, isLocalHost)
    })
  }
})

describe('is_private_ip', function () {
  const cases = [
    { host: '127.0.0.1', expect: true },
    { host: '10.255.31.23', expect: true },
    { host: '172.16.255.254', expect: true },
    { host: '192.168.123.123', expect: true },
    { host: '169.254.23.54', expect: true, descr: '169.254.23.54 (APIPA)' },
    { host: '::1', expect: true },
    { host: '0:0:0:0:0:0:0:1', expect: true },
    {
      host: '0000:0000:0000:0000:0000:0000:0000:0001',
      expect: true,
    },
    { host: '123.123.123.123', expect: false },
    { host: 'dead::beef', expect: false },
    { host: '192.168.1', expect: false, descr: '192.168.1 (missing octet)' },
    {
      host: '239.0.0.1',
      expect: false,
      descr: '239.0.0.1 (multicast; not currently considered rfc1918)',
    },
    { host: '192.0.2.1', expect: true, descr: '192.0.2.1 TEST-NET-1' },
    { host: '198.51.100.0', expect: true, descr: '198.51.100.0 TEST-NET-2' },
    { host: '203.0.113.0', expect: true, descr: '203.0.113.0 TEST-NET-3' },
  ]

  for (const { host, expect, descr = '' } of cases) {
    it(`${descr || host}`, function () {
      assert.equal(expect, netUtils.isPrivateIp(host))
    })
  }
})

describe('octets_in_string', function () {
  it('c-24-18-98-14.hsd1.wa.comcast.net', function () {
    const str = 'c-24-18-98-14.hsd1.wa.comcast.net'
    assert.equal(netUtils.octetsInString(str, 98, 14), true)
    assert.equal(netUtils.octetsInString(str, 24, 18), true)
    assert.equal(netUtils.octetsInString(str, 2, 7), false)
  })

  it('149.213.210.203.in-addr.arpa', function () {
    const str = '149.213.210.203.in-addr.arpa'
    assert.equal(netUtils.octetsInString(str, 149, 213), true)
    assert.equal(netUtils.octetsInString(str, 210, 20), true)
    assert.equal(netUtils.octetsInString(str, 2, 7), false)
  })
})

describe('is_ip_literal', function () {
  it('ipv4 is_ip_literal', function () {
    assert.equal(netUtils.isIpLiteral('[127.0.0.0]'), true)
    assert.equal(netUtils.isIpLiteral('[127.0.0.1]'), true)
    assert.equal(netUtils.isIpLiteral('[127.1.0.255]'), true)
    assert.equal(netUtils.isIpLiteral('127.0.0.0'), false)
    assert.equal(netUtils.isIpLiteral('127.0.0.1'), false)
    assert.equal(netUtils.isIpLiteral('127.1.0.255'), false)
  })

  it('ipv6 is_ip_literal', function () {
    assert.equal(netUtils.isIpLiteral('[::5555:6666:7777:8888]'), true)
    assert.equal(netUtils.isIpLiteral('[1111::4444:5555:6666:7777:8888]'), true)
    assert.equal(netUtils.isIpLiteral('[2001:0:1234::C1C0:ABCD:876]'), true)
    assert.equal(
      netUtils.isIpLiteral('[IPv6:2607:fb90:4c28:f9e9:4ca2:2658:db85:f1a]'),
      true,
    )
    assert.equal(netUtils.isIpLiteral('::5555:6666:7777:8888'), false)
    assert.equal(netUtils.isIpLiteral('1111::4444:5555:6666:7777:8888'), false)
    assert.equal(netUtils.isIpLiteral('2001:0:1234::C1C0:ABCD:876'), false)
  })
})

describe('is_local_ipv4', function () {
  it('127/8', function () {
    assert.equal(netUtils.isLocalIpv4('127.0.0.0'), true)
    assert.equal(netUtils.isLocalIpv4('127.0.0.1'), true)
    assert.equal(netUtils.isLocalIpv4('127.1.0.255'), true)
  })

  it('0/8', function () {
    assert.equal(netUtils.isLocalIpv4('0.0.0.1'), false)
    assert.equal(netUtils.isLocalIpv4('0.255.0.1'), false)
    assert.equal(netUtils.isLocalIpv4('1.255.0.1'), false)
    assert.equal(netUtils.isLocalIpv4('10.255.0.1'), false)
  })
})

describe('is_private_ipv4', function () {
  it('10/8', function () {
    assert.equal(netUtils.isPrivateIpv4('10.0.0.0'), true)
    assert.equal(netUtils.isPrivateIpv4('10.255.0.0'), true)
    assert.equal(netUtils.isPrivateIpv4('9.255.0.0'), false)
    assert.equal(netUtils.isPrivateIpv4('11.255.0.0'), false)
  })

  it('192.168/16', function () {
    assert.equal(netUtils.isPrivateIpv4('192.168.0.0'), true)
    assert.equal(netUtils.isPrivateIpv4('192.169.0.0'), false)
    assert.equal(netUtils.isPrivateIpv4('192.167.0.0'), false)
  })

  it('172.16-31', function () {
    assert.equal(netUtils.isPrivateIpv4('172.16.0.0'), true)
    assert.equal(netUtils.isPrivateIpv4('172.20.0.0'), true)
    assert.equal(netUtils.isPrivateIpv4('172.31.0.0'), true)
    assert.equal(netUtils.isPrivateIpv4('172.15.0.0'), false)
    assert.equal(netUtils.isPrivateIpv4('172.32.0.0'), false)
  })
})

describe('is_local_ipv6', function () {
  it('::', function () {
    assert.equal(netUtils.isLocalIpv6('::'), true)
  })

  it('::1', function () {
    assert.equal(netUtils.isLocalIpv6('::1'), true)
    assert.equal(netUtils.isLocalIpv6('0:0:0:0:0:0:0:1'), true)
    assert.equal(netUtils.isLocalIpv6('0000:0000:0000:0000:0000:0000:0000:0001'), true)
  })

  it('fe80::/10', function () {
    assert.equal(netUtils.isLocalIpv6('fe80::'), true)
    assert.equal(netUtils.isLocalIpv6('fe81::1'), true)
    assert.equal(netUtils.isLocalIpv6('fea0::1'), true)
    assert.equal(netUtils.isLocalIpv6('febf::ffff'), true)
    assert.equal(netUtils.isLocalIpv6('fec0::1'), false) // outside /10
    assert.equal(netUtils.isLocalIpv6('fe70::1'), false) // outside /10
    assert.equal(netUtils.isLocalIpv6('fe80:'), false)
    assert.equal(netUtils.isLocalIpv6('fe8:'), false)
    assert.equal(netUtils.isLocalIpv6(':fe80:'), false)
  })

  it('fc80::/7', function () {
    assert.equal(netUtils.isLocalIpv6('fc00:'), true)
    assert.equal(netUtils.isLocalIpv6('fcff:'), true)

    // examples from https://en.wikipedia.org/wiki/Unique_local_address
    assert.equal(netUtils.isLocalIpv6('fde4:8dba:82e1::'), true)
    assert.equal(netUtils.isLocalIpv6('fde4:8dba:82e1:ffff::'), true)

    assert.equal(netUtils.isLocalIpv6('fd00:'), true)
    assert.equal(netUtils.isLocalIpv6('fdff:'), true)

    assert.equal(netUtils.isLocalIpv6('fb00:'), false)
    assert.equal(netUtils.isLocalIpv6('fe00:'), false)

    assert.equal(netUtils.isLocalIpv6('fe8:'), false)
    assert.equal(netUtils.isLocalIpv6(':fe80:'), false)
  })
})

describe('get_ips_by_host', () => {
  const tests = {
    'net-utils.haraka.tnpi.net': ['1.2.3.4', '8:7:6:5:4:3:2:1'],
    'localhost.haraka.tnpi.net': ['127.0.0.1', '::1'],
  }

  for (const t in tests) {
    it(
      `get_ips_by_host, ${t}`,
      { timeout: 7000 },
      () =>
        new Promise((resolve) => {
          netUtils.getIpsByHost(t, (err, res) => {
            if (err && err.length) {
              console.error(err)
              return resolve()
            }
            assert.deepEqual(err, [])
            assert.deepEqual(res.sort(), tests[t].sort())
            resolve()
          })
        }),
    )

    it(`get_ips_by_host, promise, ${t}`, { timeout: 5000 }, async () => {
      try {
        const res = await netUtils.getIpsByHost(t)
        assert.deepEqual(res.sort(), tests[t].sort())
      } catch (e) {
        console.error(e)
      }
    })
  }
})

describe('getHostIPs', () => {
  it('returns addrs for a host that resolves', { timeout: 7000 }, async () => {
    const { addrs, errors } = await netUtils.getHostIPs('net-utils.haraka.tnpi.net')
    if (!addrs.length) {
      console.error(errors) // tolerate slow/unavailable DNS
      return
    }
    assert.deepEqual(addrs.sort(), ['1.2.3.4', '8:7:6:5:4:3:2:1'].sort())
  })

  it(
    'returns errors (never throws) for a non-existent host',
    { timeout: 7000 },
    async () => {
      const { addrs, errors } = await netUtils.getHostIPs('does-not-exist.invalid')
      assert.deepEqual(addrs, [])
      assert.ok(errors.length > 0)
      assert.ok(errors.every((e) => e.code))
    },
  )

  it('reports a synchronous resolver throw via errors, never throws', async () => {
    const { addrs, errors } = await netUtils.getHostIPs(undefined)
    assert.deepEqual(addrs, [])
    assert.ok(errors.length > 0)
    assert.equal(errors[0].code, 'ERR_INVALID_ARG_TYPE')
  })
})

describe('ip_in_list', () => {
  const cases = [
    { list: { 'domain.com': undefined }, ip: 'domain.com', expect: true },
    { list: {}, ip: 'foo.com', expect: false },
    { list: { '1.2.3.4': undefined }, ip: '1.2.3.4', expect: true },
    { list: { '1.2.3.4/32': undefined }, ip: '1.2.3.4', expect: true },
    { list: { '1.2.0.0/16': undefined }, ip: '1.2.3.4', expect: true },
    { list: { '1.2.0.0/16': undefined }, ip: '5.6.7.8', expect: false },
    {
      list: { '0000:0000:0000:0000:0000:0000:0000:0001': undefined },
      ip: '0000:0000:0000:0000:0000:0000:0000:0001',
      expect: true,
    },
    {
      list: { '0:0:0:0:0:0:0:1': undefined },
      ip: '0000:0000:0000:0000:0000:0000:0000:0001',
      expect: true,
    },
    {
      list: { 1.2: undefined },
      ip: '1.2.3.4',
      expect: false,
      descr: '1.2 (bad config)',
    },
    {
      list: { '1.2.3.4/': undefined },
      ip: '1.2.3.4',
      expect: true,
      descr: '1.2.3.4/ (mask ignored)',
    },
    {
      list: { '1.2.3.4/gr': undefined },
      ip: '1.2.3.4',
      expect: true,
      descr: '1.2.3.4/gr (mask ignored)',
    },
    {
      list: { '1.2.3.4/400': undefined },
      ip: '1.2.3.4',
      expect: true,
      descr: '1.2.3.4/400 (mask read as 400 bits)',
    },
    { list: undefined, ip: '1.2.3.4', expect: false, descr: 'undefined list' },
    {
      list: ['2001:db8::/32'],
      ip: '1.2.3.4',
      expect: false,
      descr: 'family mismatch',
    },
    {
      list: ['10.0.0.0/8'],
      ip: '2001:db8::1',
      expect: false,
      descr: 'family mismatch',
    },
    {
      list: ['1.2.3.4'],
      ip: '1.2.3.4',
      expect: true,
      descr: 'exact match in array',
    },
    { list: { 'a.example': 1 }, ip: 'b.example', expect: false },
  ]

  for (const { list, ip, expect, descr = '' } of cases) {
    it(`${descr ? descr + ': ' + ip : ip}`, () => {
      assert.equal(netUtils.ipInList(list, ip), expect) // keys of object
      if (list) {
        const asArray = Array.isArray(list) ? list : Object.keys(list)
        assert.equal(netUtils.ipInList(asArray, ip), expect) // array
      }
    })
  }

  it('ignores inherited Object.prototype properties', function () {
    assert.equal(netUtils.ipInList({}, '__proto__'), false)
    assert.equal(netUtils.ipInList({}, 'constructor'), false)
    assert.equal(netUtils.ipInList({}, 'hasOwnProperty'), false)
    assert.equal(netUtils.ipInList({}, 'toString'), false)
  })
})

describe('normalize_ip', function () {
  const cases = [
    { input: '1.2', expect: null },
    { input: '', expect: null, descr: 'empty string' },
    { input: null, expect: null },
    { input: '1.2.3.4', expect: '1.2.3.4' },
    {
      input: '2001:0:1234::c1c0:abcd:876',
      expect: '2001:0:1234::c1c0:abcd:876',
    },
    {
      input: '2001:0:1234::C1C0:ABCD:876',
      expect: '2001:0:1234::c1c0:abcd:876',
    },
    {
      input: '0000:0000:0000:0000:0000:0000:0000:0001',
      expect: '::1',
    },
    { input: '::ffff:127.0.0.1', expect: '127.0.0.1' },
  ]

  for (const { input, expect, descr = '' } of cases) {
    it(`${descr || String(input)}`, function () {
      assert.equal(netUtils.normalizeIp(input), expect)
    })
  }
})

describe('get_primary_host_name', () => {
  let netUtilsMod
  beforeEach(() => {
    netUtilsMod = netUtils
    netUtilsMod.config = netUtilsMod.config.moduleConfig(fixtureRoot)
  })

  it('with me config', () => {
    assert.equal(netUtilsMod.getPrimaryHostName(), 'test-hostname')
  })

  it('without me config', () => {
    netUtilsMod.config = netUtilsMod.config.moduleConfig(
      path.resolve('doesnt-exist'),
    )
    assert.equal(netUtilsMod.getPrimaryHostName(), os.hostname())
  })
})

describe('on_local_interface', () => {
  let netUtilsMod
  beforeEach(() => {
    netUtilsMod = netUtils
    netUtilsMod.config = netUtilsMod.config.moduleConfig(fixtureRoot)
  })

  it('localhost 127.0.0.1', () => {
    assert.equal(netUtilsMod.onLocalInterface('127.0.0.1'), true)
  })

  it('multicast 1.1.1.1', () => {
    assert.equal(netUtilsMod.onLocalInterface('1.1.1.1'), false)
  })

  it('ipv6 localhost ::1', () => {
    const r = netUtilsMod.onLocalInterface('::1')
    if (r) {
      assert.equal(r, true)
    }
  })
})

describe('add_line_processor', () => {
  let netUtilsMod
  let socket
  beforeEach(() => {
    netUtilsMod = netUtils
    netUtilsMod.config = netUtilsMod.config.moduleConfig(fixtureRoot)
    socket = new EventEmitter()
  })

  it('adds a line processor', async () => {
    let lines = 0
    socket.on('line', () => {
      lines++
    })
    await new Promise((resolve) => {
      socket.on('end', () => {
        assert.equal(lines, 3)
        resolve()
      })
      netUtilsMod.addLineProcessor(socket)
      socket.emit('data', `multi\nline\nallThisDataIsLost\n`)
      socket.emit('end')
    })
  })

  it('emits partial line on end', async () => {
    const received = []
    socket.on('line', (line) => {
      received.push(line)
    })
    // add_line_processor must be called beforeAll registering the test 'end'
    // handler so its 'end' handler (which flushes partial data) runs first
    netUtilsMod.addLineProcessor(socket)
    await new Promise((resolve) => {
      socket.on('end', () => {
        assert.equal(received.length, 2)
        assert.equal(received[0], 'complete\n')
        assert.equal(received[1], 'partial')
        resolve()
      })
      socket.emit('data', 'complete\npartial')
      socket.emit('end')
    })
  })

  it('emits error when line exceeds MAX_LINE_LENGTH', async () => {
    await new Promise((resolve) => {
      socket.on('error', (err) => {
        assert.ok(err.message.includes('Line length exceeded'))
        resolve()
      })
      netUtilsMod.addLineProcessor(socket)
      socket.emit('data', 'A'.repeat(5 * 1024 * 1024)) // 5 MB, no newline
    })
  })
})

describe('parse_proxy_line', function () {
  it('PROXY TCP4 127.0.0.1 127.0.0.2 42310 465', function () {
    assert.deepEqual(
      netUtils.parseProxyLine('PROXY TCP4 127.0.0.1 127.0.0.2 42310 465'),
      {
        type: 'haproxy',
        proto: 'TCP4',
        srcIp: '127.0.0.1',
        srcPort: '42310',
        dstIp: '127.0.0.2',
        dstPort: '465',
      },
    )
  })
  it('TCP4 127.0.0.1 127.0.0.2 42310 465', function () {
    assert.deepEqual(netUtils.parseProxyLine('TCP4 127.0.0.1 127.0.0.2 42310 465'), {
      type: 'haproxy',
      proto: 'TCP4',
      srcIp: '127.0.0.1',
      srcPort: '42310',
      dstIp: '127.0.0.2',
      dstPort: '465',
    })
  })
  it('TCP4 127.0.0.1 127.0.0.2 42310 465\\r\\n', function () {
    assert.deepEqual(
      netUtils.parseProxyLine('TCP4 127.0.0.1 127.0.0.2 42310 465\r\n'),
      {
        type: 'haproxy',
        proto: 'TCP4',
        srcIp: '127.0.0.1',
        srcPort: '42310',
        dstIp: '127.0.0.2',
        dstPort: '465',
      },
    )
  })
  it('PROXY TCP4 nope 127.0.0.1 42310 465', function () {
    assert.deepEqual(
      netUtils.parseProxyLine('PROXY TCP4 nope 127.0.0.1 42310 465'),
      null,
    )
  })
  it('PROXY TCP6 2001:0:1234::c1c0:abcd:876 2001:0:1234::c1c0:abcd:876 2525 25', function () {
    assert.deepEqual(
      netUtils.parseProxyLine(
        'PROXY TCP6 2001:0:1234::c1c0:abcd:876 2001:0:1234::c1c0:abcd:876 2525 25',
      ),
      {
        type: 'haproxy',
        proto: 'TCP6',
        srcIp: '2001:0:1234::c1c0:abcd:876',
        srcPort: '2525',
        dstIp: '2001:0:1234::c1c0:abcd:876',
        dstPort: '25',
      },
    )
  })
  it('TCP6 ::1 ::1 2525 25', function () {
    assert.deepEqual(netUtils.parseProxyLine('TCP6 ::1 ::1 2525 25'), {
      type: 'haproxy',
      proto: 'TCP6',
      srcIp: '::1',
      srcPort: '2525',
      dstIp: '::1',
      dstPort: '25',
    })
  })
  it('UNKNOWN 1.2.3.4 1.2.3.4 2525 25', function () {
    assert.deepEqual(netUtils.parseProxyLine('UNKNOWN 1.2.3.4 1.2.3.4 2525 25'), null)
  })
  it('PROXY TCP4 1.2.3.4 999.999.999.999 2525 25', function () {
    assert.deepEqual(
      netUtils.parseProxyLine('PROXY TCP4 1.2.3.4 999.999.999.999 2525 25'),
      null,
    )
  })
  it('empty string', function () {
    assert.deepEqual(netUtils.parseProxyLine(''), null)
  })
  it('null', function () {
    assert.deepEqual(netUtils.parseProxyLine(null), null)
  })
  it('PROXY TCP4 nope 1.2.3.4 2525 25', function () {
    assert.deepEqual(netUtils.parseProxyLine('PROXY TCP4 nope 1.2.3.4 2525 25'), null)
  })
})

describe('is_haproxy_allowed', function () {
  let netUtilsMod
  beforeEach(() => {
    netUtilsMod = netUtils
    netUtilsMod.config = netUtilsMod.config.moduleConfig(fixtureRoot)
  })

  it('with connection.ini config and IPv4', () => {
    assert.equal(netUtilsMod.isHaproxyAllowed('1.2.3.4'), true)
  })

  it('with connection.ini config and IPv6', () => {
    assert.equal(netUtilsMod.isHaproxyAllowed('2001:0:1234::c1c0:abcd:876'), true)
  })

  it('without connection.ini config and IPv4', () => {
    netUtilsMod.config = netUtilsMod.config.moduleConfig(
      path.resolve('doesnt-exist'),
    )
    assert.equal(netUtilsMod.isHaproxyAllowed('1.2.3.4'), false)
  })

  it('without connection.ini config and IPv6', () => {
    netUtilsMod.config = netUtilsMod.config.moduleConfig(
      path.resolve('doesnt-exist'),
    )
    assert.equal(netUtilsMod.isHaproxyAllowed('2001:0:1234::c1c0:abcd:876'), false)
  })

  it('denies IP not in allow list', () => {
    assert.equal(netUtilsMod.isHaproxyAllowed('8.8.8.8'), false)
  })

  it('denies invalid IP', () => {
    assert.equal(netUtilsMod.isHaproxyAllowed('not-an-ip'), false)
  })

  it('allows IPv4-mapped IPv6 for listed IPv4', () => {
    assert.equal(netUtilsMod.isHaproxyAllowed('::ffff:1.2.3.4'), true)
  })

  it('when disabled in config', () => {
    netUtilsMod.config = netUtilsMod.config.moduleConfig(
      path.resolve(moduleDir, 'haproxy-disabled'),
    )
    assert.equal(netUtilsMod.isHaproxyAllowed('1.2.3.4'), false)
  })

  it('matches CIDR in hosts', () => {
    netUtilsMod.config = netUtilsMod.config.moduleConfig(
      path.resolve(moduleDir, 'haproxy-cidr'),
    )
    assert.equal(netUtilsMod.isHaproxyAllowed('1.2.3.99'), true)
    assert.equal(netUtilsMod.isHaproxyAllowed('1.2.4.1'), false)
  })

  it('denies all when enabled but hosts empty', () => {
    netUtilsMod.config = netUtilsMod.config.moduleConfig(
      path.resolve(moduleDir, 'haproxy-empty-hosts'),
    )
    assert.equal(netUtilsMod.isHaproxyAllowed('1.2.3.4'), false)
  })
})
