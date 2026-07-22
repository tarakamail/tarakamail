import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'
const moduleDir = fileURLToPath(new URL('.', import.meta.url))
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest'

import { createRedisTestServer, makeConnection, makePlugin } from '@tarakamail/test-fixtures'

import assert from 'node:assert/strict'
import path from 'node:path'

import constants from '@tarakamail/core/constants'
import tlds from '@tarakamail/core/tld'
import ipaddr from 'ipaddr.js'
let redisServer
beforeAll(async () => {
  redisServer = await createRedisTestServer()
})

// connection with rDNS that craft_hostid resolves to a domain hostid
const makeConn = ({
  ip = '1.2.3.4',
  host = 'mail.example.com',
  relaying = false,
  isPrivate = false,
} = {}) => {
  const c = makeConnection({
    ip,
    mailFrom: 'sender@remote.example',
    relaying,
  })
  c.remote.host = host
  c.remote.isPrivate = isPrivate
  c.results.add({ name: 'fcrdns' }, { pass: 'fcrdns' })
  c.results.add({ name: 'fcrdns' }, { ptrNames: [host] })
  return c
}

let sharedDb // one real haraka-plugin-redis client, reused across tests
let plugin

const _setUp = async () => {
  await tlds.ready // haraka-tld loads its PSL asynchronously

  plugin = makePlugin('greylist', { register: false })
  plugin.config.rootPath = path.resolve(moduleDir, '../config')
  plugin.register()
  // The config package caches parsed objects. Tests below intentionally mutate
  // cfg, so isolate each plugin instance from that shared cache.
  plugin.cfg = structuredClone(plugin.cfg)

  if (!sharedDb) {
    plugin.cfg.redis = {
      ...plugin.cfg.redis,
      socket: { host: redisServer.host, port: redisServer.port },
    }
    await new Promise((res) =>
      plugin.initRedisPlugin(() => res(), { notes: {} }),
    )
    sharedDb = plugin.db
  } else {
    plugin.db = sharedDb
  }
  await sharedDb.flushDb()

  plugin.whitelist = {
    mail: { 'josef@example.com': true, 'example.org': true },
    rcpt: { 'josef@example.net': true },
    ip: [
      ipaddr.parseCIDR('123.123.123.234/32'),
      ipaddr.parseCIDR('2a02:8204:d600:8060:7920:4040:20ee:9680/128'),
      ipaddr.parseCIDR('123.210.123.234/27'),
      ipaddr.parseCIDR('2a02:8204:d600:8060:7920:eeee::/96'),
    ],
  }
  plugin.list = { dyndom: ['sgvps.net'] }
}

describe('greylist', () => {
  beforeEach(_setUp)
  afterAll(async () => {
    if (sharedDb) await sharedDb.quit()
    await redisServer.close()
  })

  describe('list membership', () => {
    it('addr_in_list matches exact envelope/rcpt entries', () => {
      assert.ok(plugin.addrInList('mail', 'josef@example.com'))
      assert.ok(plugin.addrInList('rcpt', 'josef@example.net'))
    })

    it('addr_in_list falls back to the domain part', () => {
      assert.ok(plugin.addrInList('mail', 'anyone@example.org'))
    })

    it('addr_in_list is false for unknown / undefined list', () => {
      assert.equal(plugin.addrInList('mail', 'nope@nowhere.com'), false)
      assert.equal(plugin.addrInList('bogus', 'a@b.com'), false)
    })

    it('ip_in_list matches singles and CIDR ranges', () => {
      assert.ok(plugin.ipInList('123.123.123.234'))
      assert.ok(plugin.ipInList('123.210.123.234'))
      assert.ok(
        plugin.ipInList('2a02:8204:d600:8060:7920:4040:20ee:9680'),
      )
      assert.ok(plugin.ipInList('2a02:8204:d600:8060:7920:eeee::ff00'))
      assert.equal(plugin.ipInList('8.8.8.8'), false)
    })

    it('domain_in_list matches suffixes only', () => {
      assert.ok(plugin.domainInList('dyndom', 'sgvps.net'))
      assert.ok(plugin.domainInList('dyndom', 'test.mail.sgvps.net'))
      assert.equal(plugin.domainInList('dyndom', 'example.com'), false)
      assert.equal(plugin.domainInList('missing', 'x.com'), false)
    })

    it('check_rdns_for_special_cases flags dynamic domains', () => {
      const r = plugin.checkRdnsForSpecialCases('test.sgvps.net')
      assert.equal(r.type, 'dynamic')
      assert.equal(
        plugin.checkRdnsForSpecialCases('mail.x.com'),
        false,
      )
    })
  })

  describe('key crafting', () => {
    it('craft_hostid returns the static domain for good rDNS', () => {
      assert.equal(plugin.craftHostid(makeConn()), 'example.com')
    })

    it('craft_hostid falls back to IP without FcrDNS pass', () => {
      const c = makeConnection({ withTxn: true })
      c.remote.ip = '9.9.9.9'
      c.remote.host = 'mail.example.com'
      assert.equal(plugin.craftHostid(c), '9.9.9.9')
    })

    it('craft_hostid is null without transaction/remote', () => {
      assert.equal(plugin.craftHostid({}), null)
    })

    it('craft_grey_key / craft_white_key embed the hostid', () => {
      const c = makeConn()
      assert.equal(
        plugin.craftGreyKey(c, 'a@b.com', 'c@d.com'),
        'grey:example.com:a@b.com:c@d.com',
      )
      assert.equal(plugin.craftGreyKey(c, false), 'grey:example.com:<>')
      assert.equal(plugin.craftWhiteKey(c), 'white:example.com')
    })

    it('craft_grey_key disambiguates tuples whose components contain the delimiter', () => {
      // Two distinct (from, to) pairs that collide under naked ':' join:
      //   ('a@x.com:b', 'c@y.com') → grey:HID:a@x.com:b:c@y.com
      //   ('a@x.com',   'b:c@y.com') → grey:HID:a@x.com:b:c@y.com
      // The ':b' bleeds across the from/to boundary.
      const c = makeConn()
      const k1 = plugin.craftGreyKey(c, 'a@x.com:b', 'c@y.com')
      const k2 = plugin.craftGreyKey(c, 'a@x.com', 'b:c@y.com')
      assert.notEqual(k1, k2, `keys must not collide; got '${k1}' === '${k2}'`)
    })
  })

  describe('load_config_lists tolerates missing sections', () => {
    it('does not throw when whitelist sections are absent from cfg', () => {
      // Simulate a minimal/partial config (e.g. a fresh install or a
      // partial reload) where the documented sections aren't all present.
      plugin.cfg = {}
      assert.doesNotThrow(() => plugin.loadConfigLists())
      // Each whitelist key should still be initialised to an empty container
      // so downstream code can iterate safely.
      assert.deepEqual(plugin.whitelist.mail, {})
      assert.deepEqual(plugin.whitelist.rcpt, {})
      assert.deepEqual(plugin.whitelist.ip, [])
      assert.deepEqual(plugin.list.dyndom, [])
    })
  })

  describe('skip logic', () => {
    it('should_skip_check: true with no transaction', () => {
      assert.equal(plugin.shouldSkipCheck({}), true)
    })

    it('should_skip_check: relaying and private IP skip', () => {
      assert.equal(
        plugin.shouldSkipCheck(makeConn({ relaying: true })),
        true,
      )
      assert.equal(
        plugin.shouldSkipCheck(makeConn({ isPrivate: true })),
        true,
      )
    })

    it('should_skip_check: honors config-whitelist / requested marks', () => {
      const c = makeConn()
      c.transaction.results.add(plugin, { skip: 'config-whitelist(ip)' })
      assert.equal(plugin.shouldSkipCheck(c), true)

      const c2 = makeConn()
      c2.transaction.results.add(plugin, { skip: 'requested(dnswl)' })
      assert.equal(plugin.shouldSkipCheck(c2), true)
    })

    it('should_skip_check: false for an ordinary host', () => {
      assert.equal(plugin.shouldSkipCheck(makeConn()), false)
    })

    it('process_skip_rules matches dnswl.org and mailspike', () => {
      const c = makeConn()
      c.results.add({ name: 'dnswl.org' }, { pass: 'list.dnswl.org(1)' })
      assert.equal(plugin.processSkipRules(c), 'dnswl.org(MED)')

      const c2 = makeConn()
      c2.results.add({ name: 'dnswl.org' }, { pass: 'wl.mailspike.net(18)' })
      assert.equal(plugin.processSkipRules(c2), 'mailspike(H2)')

      assert.equal(plugin.processSkipRules(makeConn()), '')
    })

    it('was_whitelisted_in_session reflects a prior pass', () => {
      const c = makeConn()
      assert.equal(plugin.wasWhitelistedInSession(c), false)
      c.transaction.results.add(plugin, { pass: 'whitelisted' })
      assert.equal(plugin.wasWhitelistedInSession(c), true)
    })
  })

  describe('hook_mail', () => {
    const run = (conn, from) =>
      new Promise((res) =>
        plugin.hookMail((...a) => res(a), conn, [{ address: from }]),
      )

    it('whitelists a configured IP', async () => {
      const c = makeConn({ ip: '123.123.123.234' })
      assert.deepEqual(await run(c, 'x@y.com'), [])
      assert.ok(c.transaction.results.has(plugin, 'skip', /ip/))
    })

    it('whitelists a configured envelope', async () => {
      const c = makeConn()
      await run(c, 'josef@example.com')
      assert.ok(c.transaction.results.has(plugin, 'skip', /envelope/))
    })

    it('records a requested skip when a skip rule matches', async () => {
      const c = makeConn()
      c.results.add({ name: 'dnswl.org' }, { pass: 'list.dnswl.org(1)' })
      await run(c, 'x@y.com')
      assert.ok(c.transaction.results.has(plugin, 'skip', /requested/))
    })

    it('passes through with no whitelist match', async () => {
      const c = makeConn()
      assert.deepEqual(await run(c, 'x@y.com'), [])
      assert.equal(c.transaction.results.has(plugin, 'skip', /./), false)
    })

    it('calls next() with no transaction', async () => {
      assert.deepEqual(await run({}, 'x@y.com'), [])
    })
  })

  describe('invoke_outcome_cb', () => {
    it('whitelisted -> bare next()', () => {
      let args = 'unset'
      plugin.invokeOutcomeCb((...a) => (args = a), true)
      assert.deepEqual(args, [])
    })

    it('not whitelisted -> DENYSOFT with config text', () => {
      let args
      plugin.invokeOutcomeCb((...a) => (args = a), false)
      assert.equal(args[0], constants.DENYSOFT)
      assert.ok(args[1])
    })
  })

  describe('redis-backed helpers', () => {
    const has = async (key) =>
      Object.keys(await plugin.db.hGetAll(key)).length > 0

    it('db_lookup grooms numeric fields', async () => {
      await plugin.db.hSet('k', {
        created: '100',
        tried: '3',
        x: 'str',
      })
      const rec = await plugin.dbLookup('k')
      assert.equal(rec.created, 100)
      assert.equal(rec.tried, 3)
      assert.equal(rec.x, 'str')
    })

    it('db_lookup returns null for a missing key', async () => {
      assert.equal(await plugin.dbLookup('absent'), null)
    })

    it('db_lookup rethrows redis errors', async () => {
      // fault injection: make one HGETALL on the real client reject
      const orig = plugin.db.hGetAll
      plugin.db.hGetAll = async () => {
        throw new Error('redis down')
      }
      try {
        await assert.rejects(() => plugin.dbLookup('k'), /redis down/)
      } finally {
        plugin.db.hGetAll = orig
      }
    })

    it('update_grey creates a record and returns it', async () => {
      const rec = await plugin.updateGrey('grey:1', true)
      assert.equal(rec.tried, 1)
      assert.equal(rec.lifetime, plugin.cfg.period.grey)
      assert.ok(await has('grey:1'))
    })

    it('update_grey on existing record returns false & bumps tried', async () => {
      await plugin.db.hSet('grey:2', { tried: '1' })
      assert.equal(await plugin.updateGrey('grey:2', false), false)
      assert.equal(Number((await plugin.db.hGetAll('grey:2')).tried), 2)
    })

    it('promote_to_white writes a white record', async () => {
      const c = makeConn()
      const res = await plugin.promoteToWhite(c, {
        created: 1,
        tried: 4,
      })
      assert.equal(res, 1)
      assert.ok(await has('white:example.com'))
    })

    it('check_and_update_white: false when no record', async () => {
      assert.equal(await plugin.checkAndUpdateWhite(makeConn()), false)
    })

    it('check_and_update_white: race condition throws', async () => {
      await plugin.db.hSet('white:example.com', {
        updated: '1',
        lifetime: '1',
      })
      await assert.rejects(
        () => plugin.checkAndUpdateWhite(makeConn()),
        /drunkard/,
      )
    })

    it('check_and_update_white: fresh record is updated', async () => {
      const now = Math.round(Date.now() / 1000)
      await plugin.db.hSet('white:example.com', {
        updated: String(now),
        lifetime: '3024000',
      })
      const res = await plugin.checkAndUpdateWhite(makeConn())
      assert.ok(Array.isArray(res))
    })
  })

  describe('process_tuple', () => {
    it('returns undefined without a hostid', async () => {
      assert.equal(
        await plugin.processTuple({}, 's@a.com', 'r@b.com'),
        undefined,
      )
    })

    it('greylists a never-seen tuple (throws notanerror)', async () => {
      await assert.rejects(
        () => plugin.processTuple(makeConn(), 's@a.com', 'r@b.com'),
        (e) => e.notanerror === true && e.record.tried === 1,
      )
    })

    it('promotes a tuple that survived the black period', async () => {
      const c = makeConn()
      const key = plugin.craftGreyKey(c, 's@a.com', 'r@b.com')
      const created = Math.round(Date.now() / 1000) - 1000 // > black (850)
      await plugin.db.hSet(key, {
        created: String(created),
        updated: String(created),
        lifetime: '90000',
        tried: '2',
      })
      const res = await plugin.processTuple(c, 's@a.com', 'r@b.com')
      assert.equal(res, 1) // promote_to_white -> expire()
    })
  })

  describe('hook_rcpt_ok', () => {
    const run = (conn, rcpt = 'rcpt@dest.example') =>
      new Promise((res) =>
        plugin.hookRcptOk((...a) => res(a), conn, { address: rcpt }),
      )

    it('skips when should_skip_check is true', async () => {
      assert.deepEqual(await run(makeConn({ relaying: true })), [])
    })

    it('passes a config-whitelisted recipient', async () => {
      const c = makeConn()
      assert.deepEqual(await run(c, 'josef@example.net'), [])
      assert.ok(c.transaction.results.has(plugin, 'skip', /recipient/))
    })

    it('greylists a new sender (DENYSOFT)', async () => {
      const args = await run(makeConn())
      assert.equal(args[0], constants.DENYSOFT)
    })

    it('lets a pre-whitelisted host straight through', async () => {
      const c = makeConn()
      const now = Math.round(Date.now() / 1000)
      await plugin.db.hSet('white:example.com', {
        updated: String(now),
        lifetime: '3024000',
      })
      assert.deepEqual(await run(c), [])
      assert.ok(c.transaction.results.has(plugin, 'pass', 'whitelisted'))
    })

    it('promotes a tuple past the black period', async () => {
      const c = makeConn()
      const key = plugin.craftGreyKey(
        c,
        c.transaction.mailFrom.address,
        'rcpt@dest.example',
      )
      const created = Math.round(Date.now() / 1000) - 1000
      await plugin.db.hSet(key, {
        created: String(created),
        updated: String(created),
        lifetime: '90000',
        tried: '2',
      })
      assert.deepEqual(await run(c), [])
    })

    it('DENYSOFTs on backend failure', async () => {
      const c = makeConn()
      // fault injection: the white-key lookup fails mid-flow
      const orig = plugin.db.hGetAll
      plugin.db.hGetAll = async () => {
        throw new Error('redis down')
      }
      try {
        const args = await run(c)
        assert.equal(args[0], constants.DENYSOFT)
      } finally {
        plugin.db.hGetAll = orig
      }
    })
  })
})
