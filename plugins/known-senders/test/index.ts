import { describe, it, beforeAll, beforeEach, afterEach, afterAll } from 'vitest'

import { Address } from '@tarakamail/core/address'
import { createRedisTestServer, makeConnection, makePlugin } from '@tarakamail/test-fixtures'
import assert from 'node:assert'

import tlds from '@tarakamail/core/tld'

// haraka-tld loads its TLD data asynchronously; without this, the early
// tests call get_organizational_domain() beforeAll the data is loaded and
// it returns null.
beforeAll(async () => {
  await tlds.ready
})

let redisServer
beforeAll(async () => {
  redisServer = await createRedisTestServer()
})
afterAll(async () => redisServer?.close())

function useIsolatedRedis(plugin) {
  plugin.cfg.redis.socket = { host: redisServer.host, port: redisServer.port }
}

describe('register', () => {
  it('registers', () => {
    const plugin = makePlugin('index')
  })

  it('loads the config', () => {
    const plugin = makePlugin('index')
    assert.deepEqual(false, 'simerson.net' in plugin.cfg.ignoredOds)
    assert.deepEqual(true, 'gmail.com' in plugin.cfg.ignoredOds)
  })
})

describe('is_authenticated', () => {
  const plugin = makePlugin('index')

  let connection

  beforeEach(() => {
    connection = makeConnection({ withTxn: true })
  })

  it('returns empty when no auth found', async () => {
    connection.transaction.mailFrom = new Address('<johndoe@test.com>')
    await new Promise((resolve) => {
      plugin.isAuthenticated(function (null1, null2, senderOd) {
        assert.equal(senderOd, undefined)
        resolve()
      }, connection)
    }, connection)
  })

  it('finds OD from FCrDNS match', async () => {
    connection.transaction.mailFrom = new Address(
      '<johndoe@validated-test.com>',
    )
    connection.results.add({ name: 'fcrdns' }, { fcrdns: 'validated-test.com' })
    await new Promise((resolve) => {
      plugin.isAuthenticated(function (null1, null2, senderOd) {
        assert.equal(senderOd, 'validated-test.com')
        resolve()
      }, connection)
    }, connection)
  })

  it('finds OD from FCrDNS array match', async () => {
    connection.transaction.mailFrom = new Address(
      '<johndoe@validated-test.com>',
    )
    connection.results.add(
      { name: 'fcrdns' },
      { fcrdns: ['validated-test.com'] },
    )
    await new Promise((resolve) => {
      plugin.isAuthenticated(function (null1, null2, senderOd) {
        assert.equal(senderOd, 'validated-test.com')
        resolve()
      }, connection)
    }, connection)
  })

  it('misses OD on FCrDNS miss', async () => {
    connection.transaction.mailFrom = new Address('<johndoe@invalid-test.com>')
    connection.results.add({ name: 'fcrdns' }, { fcrdns: 'valid-test.com' })
    await new Promise((resolve) => {
      plugin.isAuthenticated((null1, null2, senderOd) => {
        assert.equal(senderOd, undefined)
        resolve()
      }, connection)
    }, connection)
  })

  it('finds OD on SPF mfrom match', async () => {
    connection.transaction.mailFrom = new Address('<johndoe@spf-mfrom.com>')
    connection.transaction.results.add(
      { name: 'spf' },
      {
        scope: 'mfrom',
        result: 'Pass',
        domain: 'spf-mfrom.com',
      },
    )

    await new Promise((resolve) => {
      plugin.isAuthenticated(function (null1, null2, senderOd) {
        assert.equal(senderOd, 'spf-mfrom.com')
        resolve()
      }, connection)
    }, connection)
  })

  it('finds OD on SPF helo match', async () => {
    connection.transaction.mailFrom = new Address('<johndoe@helo-pass.com>')
    connection.results.add(
      { name: 'spf' },
      {
        scope: 'helo',
        result: 'Pass',
        domain: 'helo-pass.com',
      },
    )

    await new Promise((resolve) => {
      plugin.isAuthenticated((null1, null2, senderOd) => {
        assert.equal(senderOd, 'helo-pass.com')
        resolve()
      }, connection)
    }, connection)
  })

  it('does not match when sender host has no public suffix (FCrDNS)', async () => {
    // both MAIL FROM host and fcrdns host reduce to null via haraka-tld.
    // Without guards, `null === null` produces a false-positive match
    // and `sender: null` is stored in transaction results.
    connection.transaction.mailFrom = new Address('<johndoe@localhost>')
    connection.results.add({ name: 'fcrdns' }, { fcrdns: 'localhost' })
    await new Promise((resolve) => {
      plugin.isAuthenticated((null1, null2, senderOd) => {
        assert.strictEqual(senderOd, undefined)
        const res = connection.transaction.results.get(plugin.name)
        assert.strictEqual(res?.sender, undefined)
        resolve()
      }, connection)
    }, connection)
  })

  it('does not match when sender host has no public suffix (SPF)', async () => {
    connection.transaction.mailFrom = new Address('<johndoe@localhost>')
    connection.transaction.results.add(
      { name: 'spf' },
      { scope: 'mfrom', result: 'Pass', domain: 'localhost' },
    )
    await new Promise((resolve) => {
      plugin.isAuthenticated((null1, null2, senderOd) => {
        assert.strictEqual(senderOd, undefined)
        const res = connection.transaction.results.get(plugin.name)
        assert.strictEqual(res?.sender, undefined)
        resolve()
      }, connection)
    }, connection)
  })
})

describe('check_recipient', () => {
  let connection

  beforeEach(() => {
    connection = makeConnection({ withTxn: true })
  })

  it('reduces domain to OD', async () => {
    const plugin = makePlugin('index', { register: false })
    plugin.validatedSenderOd = 'example.com'

    await new Promise((resolve) => {
      plugin.checkRecipient(
        () => {
          const res = connection.transaction.results.get(plugin.name)
          assert.equal(res.rcptOds[0], 'example.com')
          resolve()
        },
        connection,
        new Address('<user@host.example.com>'),
      )
    })
  })
})

describe('update_sender', () => {
  let connection, plugin

  beforeEach(async () => {
    connection = makeConnection({ relaying: true, withTxn: true })

    plugin = makePlugin('index', { register: false })
    plugin.inherits('@tarakamail/plugin-redis')
    plugin.loadSenderIni()
    plugin.cfg.redis.database = 12
    useIsolatedRedis(plugin)
    await new Promise((resolve) => {
      plugin.initRedisPlugin(resolve)
    })
    await plugin.db.flushDb()
  })

  afterEach(async () => {
    await plugin.db.quit()
  })

  it('gets the sender domain', async () => {
    connection.transaction.mailFrom = new Address('<johndoe@example.com>')

    await new Promise((resolve) => {
      plugin.updateSender(function (null1, null2, senderDom, rcptDoms) {
        assert.equal(senderDom, 'example.com')
        assert.deepEqual(rcptDoms, [])
        resolve()
      }, connection)
    }, connection)
  })

  it('gets the recipient domain', async () => {
    connection.transaction.mailFrom = new Address('<johndoe@example.com>')
    connection.transaction.rcptTo.push(new Address('<jane@test1.com>'))

    await new Promise((resolve) => {
      plugin.updateSender(function (null1, null2, senderDom, rcptDoms) {
        assert.equal(senderDom, 'example.com')
        assert.deepEqual(rcptDoms, ['test1.com'])
        resolve()
      }, connection)
    }, connection)
  })

  it('gets the recipient domains', async () => {
    connection.transaction.mailFrom = new Address('<johndoe@example.com>')
    connection.transaction.rcptTo.push(new Address('<jane@test1.com>'))
    connection.transaction.rcptTo.push(new Address('<jane@test2.com>'))

    await new Promise((resolve) => {
      plugin.updateSender(function (null1, null2, senderDom, rcptDoms) {
        assert.equal(senderDom, 'example.com')
        assert.deepEqual(rcptDoms, ['test1.com', 'test2.com'])
        resolve()
      }, connection)
    }, connection)
  })
})

describe('get_rcpt_ods', () => {
  it('always returns an array', () => {})
})

describe('get_sender_domain_by_txn', () => {
  let plugin, connection

  beforeEach(() => {
    plugin = makePlugin('known-senders', { register: false })
    connection = makeConnection({ withTxn: true })
  })

  it('returns a sender domain: example.com', () => {
    connection.transaction.mailFrom = new Address('<user@mail.example.com>')
    assert.equal(
      plugin.getSenderDomainByTxn(connection.transaction),
      'example.com',
    )
  })

  it('returns a sender domain: mail.example.com', () => {
    connection.transaction.mailFrom = new Address('<user@mail.example.com>')
    assert.equal(
      plugin.getSenderDomainByTxn(connection.transaction),
      'example.com',
    )
  })

  it('returns a sender domain: bbc.co.uk', () => {
    connection.transaction.mailFrom = new Address('<user@anything.bbc.co.uk>')
    assert.equal(
      plugin.getSenderDomainByTxn(connection.transaction),
      'bbc.co.uk',
    )
  })
})

describe('get_recipient_domains_by_txn', () => {
  let plugin, connection

  beforeEach(() => {
    plugin = makePlugin('known-senders', { register: false })
    connection = makeConnection({ withTxn: true })
  })

  it('retrieves domains from txn recipients: example.com', () => {
    const txn = connection.transaction
    txn.rcptTo.push(new Address('<user@example.com>'))
    const rcptDoms = plugin.getRecipientDomainsByTxn(txn)
    assert.deepEqual(rcptDoms, ['example.com'], rcptDoms)
  })

  it('retrieves domains from txn recipients: example[1-2].com', () => {
    const txn = connection.transaction
    txn.rcptTo.push(new Address('<user@example1.com>'))
    txn.rcptTo.push(new Address('<user@example2.com>'))
    const rcptDoms = plugin.getRecipientDomainsByTxn(txn)
    assert.deepEqual(rcptDoms, ['example1.com', 'example2.com'], rcptDoms)
  })

  it('retrieves unique domains from txn recipients: example.com', () => {
    const txn = connection.transaction
    txn.rcptTo.push(new Address('<user1@example.com>'))
    txn.rcptTo.push(new Address('<user2@example.com>'))
    const rcptDoms = plugin.getRecipientDomainsByTxn(txn)
    assert.deepEqual(rcptDoms, ['example.com'], rcptDoms)
  })

  it('skips recipients whose host has no organizational domain', () => {
    // hosts without a recognised public suffix (IP literals, localhost,
    // bare names) make haraka-tld return null. Those must not leak into
    // the returned array, or downstream Redis calls fail (issue #41).
    const txn = connection.transaction
    txn.rcptTo.push(new Address('<user@localhost>'))
    txn.rcptTo.push(new Address('<user@example.com>'))
    const rcptDoms = plugin.getRecipientDomainsByTxn(txn)
    assert.deepEqual(rcptDoms, ['example.com'], rcptDoms)
  })
})

describe('is_dkim_authenticated', () => {
  let connection, plugin

  beforeEach(async () => {
    connection = makeConnection({ withTxn: true })

    plugin = makePlugin('known-senders')
    plugin.cfg.redis.database = 12
    useIsolatedRedis(plugin)
    await new Promise((resolve) => {
      plugin.initRedisPlugin(resolve)
    })
    await plugin.db.flushDb()
  })

  afterEach(async () => {
    await plugin.db.quit()
  })

  it('finds dkim results (with prior FCrDNS/SPF sender)', async () => {
    const txn = connection.transaction

    txn.results.add(plugin, { sender: 'sender.com' })
    txn.results.push(plugin, { rcptOds: 'rcpt.com' })
    txn.results.add({ name: 'dkim' }, { pass: ['sender.com'] })

    await new Promise((resolve) => {
      plugin.isDkimAuthenticated(() => {
        const res = txn.results.get(plugin.name)
        assert.equal('dkim', res.auth)
        resolve()
      }, connection)
    }, connection)
  })

  it('authenticates via DKIM alone (no prior FCrDNS/SPF)', async () => {
    const txn = connection.transaction

    txn.mailFrom = new Address('<user@sender.com>')
    txn.results.push(plugin, { rcptOds: 'rcpt.com' })
    txn.results.add({ name: 'dkim' }, { pass: ['sender.com'] })

    await new Promise((resolve) => {
      plugin.isDkimAuthenticated(() => {
        const res = txn.results.get(plugin.name)
        assert.equal('dkim', res.auth)
        resolve()
      }, connection)
    }, connection)
  })

  it('skips if no dkim results present', async () => {
    const txn = connection.transaction

    txn.mailFrom = new Address('<user@sender.com>')
    txn.results.push(plugin, { rcptOds: 'rcpt.com' })

    await new Promise((resolve) => {
      plugin.isDkimAuthenticated(() => {
        const res = txn.results.get(plugin.name)
        assert.ok(!res || !res.auth)
        resolve()
      }, connection)
    }, connection)
  })

  it('skips if dkim pass domain does not match sender_od', async () => {
    const txn = connection.transaction

    txn.mailFrom = new Address('<user@sender.com>')
    txn.results.push(plugin, { rcptOds: 'rcpt.com' })
    txn.results.add({ name: 'dkim' }, { pass: ['other.com'] })

    await new Promise((resolve) => {
      plugin.isDkimAuthenticated(() => {
        const res = txn.results.get(plugin.name)
        assert.ok(!res || !res.auth)
        resolve()
      }, connection)
    }, connection)
  })
})
