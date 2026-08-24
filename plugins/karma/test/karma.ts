import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'
import { describe, it, beforeAll, afterAll, beforeEach, afterEach } from 'vitest'

import { Address } from '@tarakamail/core/address'
import { createRedisTestServer, makeConnection, makePlugin, stub } from '@tarakamail/test-fixtures'

import assert from 'node:assert'
import * as redis from 'redis'

import constants from '@tarakamail/core/constants'

let redisServer
beforeAll(async () => {
  redisServer = await createRedisTestServer()
})
afterAll(async () => redisServer?.close())

function _setUp() {
  const plugin = makePlugin('karma', { register: false })
  plugin.cfg = { main: {}, asn: {}, redis: {} }
  plugin.denyHooks = ['connect']
  plugin.tarpitHooks = ['connect']

  const connection = makeConnection({ withTxn: true, server: { notes: {} } })
  // makeConnection's `server` option lands in 1.7.1; pre-1.7.1 it's a no-op
  // and connection.server is {}. Seed notes explicitly so tests that inject
  // shared state (e.g. notes.redis) work on both versions.
  connection.server.notes ??= {}

  return { plugin, connection }
}

// Reduce repetition in check_result_* tests
function makeAward(overrides = {}) {
  return {
    id: 1,
    award: 2,
    operator: 'equals',
    value: 'test',
    reason: 'testing',
    plugin: 'test',
    ...overrides,
  }
}

describe('karma_init', () => {
  it('load_karma_ini', () => {
    const plugin = makePlugin('karma', { register: false })
    plugin.inherits('@tarakamail/plugin-redis')
    plugin.loadKarmaIni()
    assert.ok(plugin.cfg.asn)
    assert.ok(plugin.denyHooks)
  })

  it('register installs hook bindings and deny_exclude_plugins defaults', () => {
    const plugin = makePlugin('karma', { register: false })
    plugin.register()
    assert.ok(plugin.denyExcludePlugins.includes('access'))
    assert.ok(plugin.denyExcludePlugins.includes('tls'))
    // hook EVENT names are protocol identifiers (verbatim); the harness
    // records the method name exactly as karma passes it (production core
    // camelCases method names at dispatch time)
    assert.ok(plugin.hooks.init_master.includes('init_redis_plugin'))
    assert.ok(plugin.hooks.connect_init.includes('results_init'))
    assert.ok(plugin.hooks.connect_init.includes('ip_history_from_redis'))
  })

  it('load_karma_ini maps redis.server_ip -> redis.host (back-compat)', () => {
    const plugin = makePlugin('karma', { register: false })
    plugin.inherits('@tarakamail/plugin-redis')
    const orig = plugin.config.get.bind(plugin.config)
    plugin.config.get = (name, ...rest) => {
      const cfg = orig(name, ...rest)
      if (name === 'karma.ini')
        cfg.redis = { serverIp: '10.0.0.1', serverPort: '6380' }
      return cfg
    }
    plugin.loadKarmaIni()
    assert.equal(plugin.cfg.redis.host, '10.0.0.1')
    assert.equal(plugin.cfg.redis.port, '6380')
  })
})

describe('results_init', () => {
  let plugin, connection
  beforeEach(() => ({ plugin, connection } = _setUp()))

  it('pre-init has no karma results', () => {
    assert.strictEqual(undefined, connection.results.get('karma'))
  })

  it('empty cfg initializes score', () => {
    plugin.resultsInit(stub, connection)
    assert.ok(connection.results.get('karma'))
  })

  it('cfg with awards initializes todo', () => {
    plugin.cfg.awards = { test: 1 }
    plugin.resultsInit(stub, connection)
    const r = connection.results.get('karma')
    assert.ok(r)
    assert.ok(r.todo)
  })

  it('private IP is skipped', () => {
    connection.remote.isPrivate = true
    plugin.resultsInit(stub, connection)
    assert.strictEqual(undefined, connection.results.get('karma'))
  })

  it('logs error and skips when already initialized', () => {
    connection.results.add({ name: 'karma' }, { score: 0 })
    let errCalled = false
    connection.logerror = () => {
      errCalled = true
    }
    plugin.resultsInit(stub, connection)
    assert.ok(errCalled)
  })

  it('disable_karma flag is skipped', () => {
    connection.notes.disableKarma = true
    plugin.resultsInit(stub, connection)
    assert.strictEqual(undefined, connection.results.get('karma'))
  })

  it('calls next when another plugin already created notes.redis', async () => {
    plugin.resultAwards = { dnsbl: {} }
    plugin.cfg.redis = {}
    connection.server.notes.redis = { publish: () => Promise.resolve() }
    connection.notes.redis = { existing: true }
    await new Promise((resolve) => plugin.resultsInit(resolve, connection))
  })
})

describe('should_we_skip', () => {
  let plugin, connection
  beforeEach(() => ({ plugin, connection } = _setUp()))

  it('returns false for normal connections', () => {
    assert.strictEqual(false, plugin.shouldWeSkip(connection))
  })

  it('returns true for private IPs', () => {
    connection.remote.isPrivate = true
    assert.strictEqual(true, plugin.shouldWeSkip(connection))
  })

  it('returns true when disable_karma is set', () => {
    connection.notes.disableKarma = true
    assert.strictEqual(true, plugin.shouldWeSkip(connection))
  })
})

describe('assemble_note_obj', () => {
  let plugin, connection
  beforeEach(() => ({ plugin, connection } = _setUp()))

  it('returns undefined for missing note', () => {
    assert.strictEqual(
      undefined,
      plugin.assembleNoteObj(connection, 'notes.auth_fails'),
    )
  })

  it('returns value for existing note', () => {
    connection.notes.authFails = [1, 2]
    assert.deepStrictEqual(
      [1, 2],
      plugin.assembleNoteObj(connection, 'notes.auth_fails'),
    )
  })

  it('handles phase-prefixed keys (rcpt_to.qmd)', () => {
    connection.notes['rcpt_to.qmd'] = { test: 1 }
    assert.strictEqual(
      1,
      plugin.assembleNoteObj(connection, 'notes.rcpt_to.qmd.test'),
    )
  })
})

describe('hook_deny', () => {
  let plugin, connection
  beforeEach(() => {
    ;({ plugin, connection } = _setUp())
    plugin.rspamdDenyAsns = []
  })

  it('no pi_name resumes connection with OK', () => {
    let rc
    plugin.hookDeny(
      (r) => {
        rc = r
      },
      connection,
      ['', '', '', ''],
    )
    assert.strictEqual(constants.OK, rc)
  })

  it('pi_name=karma passes through', () => {
    let rc
    plugin.hookDeny(
      (r) => {
        rc = r
      },
      connection,
      ['', '', 'karma', ''],
    )
    assert.strictEqual(undefined, rc)
  })

  it('excluded plugin passes through', () => {
    let rc
    plugin.denyExcludePlugins = ['access']
    plugin.hookDeny(
      (r) => {
        rc = r
      },
      connection,
      ['', '', 'access', ''],
    )
    assert.strictEqual(undefined, rc)
  })

  it('excluded hook rcpt_to passes through', () => {
    let rc
    plugin.denyExcludeHooks = ['rcpt_to']
    plugin.hookDeny(
      (r) => {
        rc = r
      },
      connection,
      ['', '', '', '', '', 'rcpt_to'],
    )
    assert.strictEqual(undefined, rc)
  })

  it('excluded hook queue passes through', () => {
    let rc
    plugin.denyExcludeHooks = ['queue']
    plugin.hookDeny(
      (r) => {
        rc = r
      },
      connection,
      ['', '', '', '', '', 'queue'],
    )
    assert.strictEqual(undefined, rc)
  })

  it('DENYSOFT resumes connection with OK', () => {
    let rc
    plugin.hookDeny(
      (r) => {
        rc = r
      },
      connection,
      [constants.DENYSOFT, '', '', '', '', ''],
    )
    assert.strictEqual(constants.OK, rc)
  })

  it('no connection results resumes with OK', () => {
    let rc
    connection.results = null
    plugin.hookDeny(
      (r) => {
        rc = r
      },
      connection,
      ['', '', '', '', '', ''],
    )
    assert.strictEqual(constants.OK, rc)
  })

  it('intercepted DENYSOFT records deny_rc=DENYSOFT', () => {
    plugin.denyExcludePlugins = []
    plugin.denyExcludeHooks = []
    plugin.hookDeny(() => {}, connection, [
      constants.DENYSOFT,
      '',
      'rspamd',
      '',
      '',
      '',
    ])
    assert.strictEqual(
      constants.DENYSOFT,
      connection.results.get('karma').denyRc,
    )
  })

  it('intercepted DENY records deny_rc=DENY', () => {
    plugin.denyExcludePlugins = []
    plugin.denyExcludeHooks = []
    plugin.hookDeny(() => {}, connection, [
      constants.DENY,
      '',
      'someplugin',
      '',
      '',
      '',
    ])
    assert.strictEqual(constants.DENY, connection.results.get('karma').denyRc)
  })

  it('intercepted DENYSOFTDISCONNECT records deny_rc=DENYSOFT', () => {
    plugin.denyExcludePlugins = []
    plugin.denyExcludeHooks = []
    plugin.hookDeny(() => {}, connection, [
      constants.DENYSOFTDISCONNECT,
      '',
      'someplugin',
      '',
      '',
      '',
    ])
    assert.strictEqual(
      constants.DENYSOFT,
      connection.results.get('karma').denyRc,
    )
  })

  it('intercepted DENYDISCONNECT records deny_rc=DENY', () => {
    plugin.denyExcludePlugins = []
    plugin.denyExcludeHooks = []
    plugin.hookDeny(() => {}, connection, [
      constants.DENYDISCONNECT,
      '',
      'someplugin',
      '',
      '',
      '',
    ])
    assert.strictEqual(constants.DENY, connection.results.get('karma').denyRc)
  })

  it('hard deny is not downgraded by a later soft deny', () => {
    plugin.denyExcludePlugins = []
    plugin.denyExcludeHooks = []
    plugin.hookDeny(() => {}, connection, [
      constants.DENY,
      '',
      'someplugin',
      '',
      '',
      '',
    ])
    plugin.hookDeny(() => {}, connection, [
      constants.DENYSOFT,
      '',
      'rspamd',
      '',
      '',
      '',
    ])
    assert.strictEqual(constants.DENY, connection.results.get('karma').denyRc)
  })

  it('soft deny is upgraded by a later hard deny', () => {
    plugin.denyExcludePlugins = []
    plugin.denyExcludeHooks = []
    plugin.hookDeny(() => {}, connection, [
      constants.DENYSOFT,
      '',
      'rspamd',
      '',
      '',
      '',
    ])
    plugin.hookDeny(() => {}, connection, [
      constants.DENY,
      '',
      'someplugin',
      '',
      '',
      '',
    ])
    assert.strictEqual(constants.DENY, connection.results.get('karma').denyRc)
  })
})

describe('should_rspamd_deny', () => {
  let plugin, connection

  function setupGreylist() {
    ;({ plugin, connection } = _setUp())
    plugin.cfg.rspamdDeny = { spamassassinScore: 5 }
    plugin.rspamdDenyAsns = ['64496']
    connection.results.add({ name: 'asn' }, { asn: 64496 })
    connection.transaction.results.add({ name: 'spamassassin' }, { hits: 7 })
    connection.transaction.results.add({ name: 'rspamd' }, { score: 8 })
  }

  it('returns false when rspamdDenyAsns is not configured', () => {
    ;({ plugin, connection } = _setUp())
    plugin.rspamdDenyAsns = []
    assert.strictEqual(false, plugin.shouldRspamdDeny(connection))
  })

  it('returns false when connection ASN is not in the list', () => {
    setupGreylist()
    plugin.rspamdDenyAsns = ['99999'] // different ASN
    assert.strictEqual(false, plugin.shouldRspamdDeny(connection))
  })

  it('returns false when connection has no ASN result', () => {
    const { plugin: p, connection: c } = _setUp()
    p.cfg.rspamdDeny = { spamassassinScore: 5 }
    p.rspamdDenyAsns = ['64496']
    // no ASN result added
    assert.strictEqual(false, p.shouldRspamdDeny(c))
  })

  it('falls back to geoip result for ASN', () => {
    ;({ plugin, connection } = _setUp())
    plugin.cfg.rspamdDeny = { spamassassinScore: 5 }
    plugin.rspamdDenyAsns = ['64496']
    connection.results.add({ name: 'geoip' }, { asn: 64496 })
    connection.transaction.results.add({ name: 'spamassassin' }, { hits: 7 })
    connection.transaction.results.add({ name: 'rspamd' }, { score: 8 })
    assert.strictEqual(true, plugin.shouldRspamdDeny(connection))
  })

  it('returns false when SpamAssassin score is below threshold', () => {
    setupGreylist()
    connection.transaction.results.add({ name: 'spamassassin' }, { hits: 4 })
    assert.strictEqual(false, plugin.shouldRspamdDeny(connection))
  })

  it('returns true when SpamAssassin score meets threshold', () => {
    setupGreylist()
    connection.transaction.results.add({ name: 'spamassassin' }, { hits: 5 }) // == threshold
    assert.strictEqual(true, plugin.shouldRspamdDeny(connection))
  })

  it('returns false when SpamAssassin result is absent', () => {
    const { plugin: p, connection: c } = _setUp()
    p.cfg.rspamdDeny = { spamassassinScore: 5 }
    p.rspamdDenyAsns = ['64496']
    c.results.add({ name: 'asn' }, { asn: 64496 })
    assert.strictEqual(false, p.shouldRspamdDeny(c))
  })

  it('returns true when ASN matches and SA score exceeds threshold', () => {
    setupGreylist()
    assert.strictEqual(true, plugin.shouldRspamdDeny(connection))
  })

  it('returns true for image-only spam from Google Groups header is present', () => {
    ;({ plugin, connection } = _setUp())
    plugin.cfg.rspamdDeny = { spamassassinScore: 5 }
    plugin.rspamdDenyAsns = ['15169']
    connection.results.add({ name: 'asn' }, { asn: 15169 })
    connection.transaction.header.add('X-Google-Group-Id', '47959600965')
    connection.transaction.header.add(
      'Content-Type',
      'multipart/related; boundary="0000000000004627ae065116fa7a"',
    )
    assert.strictEqual(true, plugin.shouldRspamdDeny(connection))
  })

  it('returns false for multipart/related when ASN is not listed', () => {
    ;({ plugin, connection } = _setUp())
    plugin.cfg.rspamdDeny = { spamassassinScore: 5 }
    plugin.rspamdDenyAsns = ['99999']
    connection.results.add({ name: 'asn' }, { asn: 15169 })
    connection.transaction.header.add(
      'Content-Type',
      'multipart/related; boundary="abc"',
    )
    assert.strictEqual(false, plugin.shouldRspamdDeny(connection))
  })
})

describe('hook_deny rspamd greylist', () => {
  let plugin, connection

  function setupGreylistDeny() {
    ;({ plugin, connection } = _setUp())
    plugin.denyExcludePlugins = []
    plugin.denyExcludeHooks = []
    plugin.cfg.rspamdDeny = { spamassassinScore: 5 }
    plugin.rspamdDenyAsns = ['64496']
    connection.results.add({ name: 'asn' }, { asn: 64496 })
    connection.transaction.results.add({ name: 'spamassassin' }, { hits: 7 })
  }

  it('rspamd DENYSOFT passes through when all conditions are met', () => {
    setupGreylistDeny()
    let rc
    plugin.hookDeny(
      (r) => {
        rc = r
      },
      connection,
      [constants.DENYSOFT, 'greylist', 'rspamd', '', '', ''],
    )
    assert.strictEqual(undefined, rc)
  })

  it('rspamd DENYSOFT is intercepted when ASN is not in list', () => {
    setupGreylistDeny()
    plugin.rspamdDenyAsns = ['99999']
    let rc
    plugin.hookDeny(
      (r) => {
        rc = r
      },
      connection,
      [constants.DENYSOFT, 'greylist', 'rspamd', '', '', ''],
    )
    assert.strictEqual(constants.OK, rc)
  })
})

describe('get_award_location', () => {
  let plugin, connection
  beforeEach(() => ({ plugin, connection } = _setUp()))

  it('relaying=false', () => {
    connection.relaying = false
    assert.strictEqual(false, plugin.getAwardLocation(connection, 'relaying'))
  })

  it('relaying=true', () => {
    connection.relaying = true
    assert.strictEqual(true, plugin.getAwardLocation(connection, 'relaying'))
  })

  it('undefined note returns undefined', () => {
    assert.strictEqual(
      undefined,
      plugin.getAwardLocation(connection, 'notes.undef'),
    )
  })

  it('notes.tarpit=2', () => {
    connection.notes = { tarpit: 2 }
    assert.strictEqual(2, plugin.getAwardLocation(connection, 'notes.tarpit'))
  })

  it('results.geoip', () => {
    connection.results.add('geoip', { country: 'US' })
    assert.strictEqual(
      'US',
      plugin.getAwardLocation(connection, 'results.geoip').country,
    )
  })

  it('results.karma on connection', () => {
    connection.results.add('karma', { score: -1 })
    assert.strictEqual(
      -1,
      plugin.getAwardLocation(connection, 'results.karma').score,
    )
  })

  it('results.karma falls back to transaction', () => {
    connection.transaction.results.add('karma', { score: -1 })
    assert.strictEqual(
      -1,
      plugin.getAwardLocation(connection, 'results.karma').score,
    )
  })

  it('transaction.results with no transaction result returns undefined', () => {
    connection.results.add('karma', { score: -1 })
    assert.strictEqual(
      undefined,
      plugin.getAwardLocation(connection, 'transaction.results.karma'),
    )
  })

  it('results.auth/auth_base', () => {
    connection.results.add('auth/auth_base', { fail: 'PLAIN' })
    assert.strictEqual(
      'PLAIN',
      plugin.getAwardLocation(connection, 'results.auth/auth_base').fail[0],
    )
  })

  it('unknown location logs debug', () => {
    let called = false
    connection.logdebug = () => {
      called = true
    }
    plugin.getAwardLocation(connection, 'foo.bar.baz')
    assert.ok(called)
  })
})

describe('get_award_condition', () => {
  let plugin
  beforeEach(() => ({ plugin } = _setUp()))

  it('extracts condition from key @value syntax', () => {
    assert.strictEqual(
      '4000',
      plugin.getAwardCondition('results.geoip.distance@4000', '-1 if gt'),
    )
    assert.strictEqual(
      '4000',
      plugin.getAwardCondition(
        'results.geoip.distance@uniq',
        '-1 if gt 4000',
      ),
    )
  })

  it('extracts condition for in operator', () => {
    assert.strictEqual(
      'plain',
      plugin.getAwardCondition(
        'results.auth/auth_base.fail@plain',
        '-1 if in',
      ),
    )
  })
})

describe('check_awards', () => {
  let plugin, connection
  beforeEach(() => ({ plugin, connection } = _setUp()))

  it('returns early with no karma results', () => {
    assert.strictEqual(undefined, plugin.checkAwards(connection))
  })

  it('returns early with empty todo', () => {
    connection.results.add('karma', { todo: {} })
    assert.strictEqual(undefined, plugin.checkAwards(connection))
  })

  it('gt operator: no award at boundary', () => {
    connection.results.add('karma', {
      todo: { 'results.geoip.distance@4000': '-1 if gt 4000' },
    })
    connection.results.add('geoip', { distance: 4000 })
    plugin.checkAwards(connection)
    assert.strictEqual(undefined, connection.results.get('karma').fail?.[0])
  })

  it('gt operator: scores above threshold', () => {
    connection.results.add('karma', {
      todo: { 'results.geoip.distance@4000': '-1 if gt 4000' },
    })
    connection.results.add('geoip', { distance: 4001 })
    plugin.checkAwards(connection)
    assert.strictEqual(
      'geoip.distance',
      connection.results.get('karma').fail[0],
    )
  })

  it('in operator: auth failure', () => {
    connection.results.add('karma', {
      todo: { 'results.auth/auth_base.fail@PLAIN': '-1 if in' },
    })
    connection.results.add('auth/auth_base', { fail: 'PLAIN' })
    plugin.checkAwards(connection)
    assert.strictEqual(
      'auth/auth_base.fail',
      connection.results.get('karma').fail[0],
    )
  })

  it('in operator: phase-prefixed result', () => {
    connection.results.add('karma', {
      todo: { 'results.rcpt_to.qmd.pass@exist': '1 if in' },
    })
    connection.results.add('rcpt_to.qmd', { pass: 'exist' })
    plugin.checkAwards(connection)
    assert.strictEqual('qmd.pass', connection.results.get('karma').pass[0])
  })

  it('equals operator', () => {
    connection.results.add('karma', {
      todo: { 'notes.test@val': '1 if equals val' },
    })
    connection.notes.test = 'val'
    plugin.checkAwards(connection)
    assert.strictEqual('test', connection.results.get('karma').pass[0])
  })

  it('gt operator', () => {
    connection.results.add('karma', { todo: { 'notes.test@5': '1 if gt 5' } })
    connection.notes.test = 6
    plugin.checkAwards(connection)
    assert.strictEqual('test', connection.results.get('karma').pass[0])
  })

  it('lt operator', () => {
    connection.results.add('karma', { todo: { 'notes.test@5': '1 if lt 5' } })
    connection.notes.test = 4
    plugin.checkAwards(connection)
    assert.strictEqual('test', connection.results.get('karma').pass[0])
  })

  it('match operator on string', () => {
    connection.results.add('karma', {
      todo: { 'notes.test@val': '1 if match val' },
    })
    connection.notes.test = 'avalb'
    plugin.checkAwards(connection)
    assert.strictEqual('test', connection.results.get('karma').pass[0])
  })

  it('match operator on array match', () => {
    connection.results.add('karma', {
      todo: { 'notes.test@val': '1 if match val' },
    })
    connection.notes.test = ['avalb', 'other']
    plugin.checkAwards(connection)
    assert.strictEqual('test', connection.results.get('karma').pass[0])
  })

  it('match operator on array mismatch', () => {
    connection.results.add('karma', {
      todo: { 'notes.test@val': '1 if match val' },
    })
    connection.notes.test = ['other', 'another']
    plugin.checkAwards(connection)
    const k = connection.results.get('karma')
    assert.ok(!k.pass || k.pass.length === 0)
  })

  it('length operator gt', () => {
    connection.results.add('karma', {
      todo: { 'notes.test': '1 if length gt 3' },
    })
    connection.notes.test = 'abcd'
    plugin.checkAwards(connection)
    assert.strictEqual('test', connection.results.get('karma').pass[0])
  })

  it('length operator lt', () => {
    connection.results.add('karma', {
      todo: { 'notes.test': '1 if length lt 5' },
    })
    connection.notes.test = 'abcd'
    plugin.checkAwards(connection)
    assert.strictEqual('test', connection.results.get('karma').pass[0])
  })

  it('length operator equals', () => {
    connection.results.add('karma', {
      todo: { 'notes.test': '1 if length equals 4' },
    })
    connection.notes.test = 'abcd'
    plugin.checkAwards(connection)
    assert.strictEqual('test', connection.results.get('karma').pass[0])
  })

  it('length operator unknown logs error', () => {
    let called = false
    connection.logerror = () => {
      called = true
    }
    connection.results.add('karma', {
      todo: { 'notes.test': '1 if length foo 3' },
    })
    connection.notes.test = 'abcd'
    plugin.checkAwards(connection)
    assert.ok(called)
  })

  it('in operator with array match', () => {
    connection.results.add('karma', { todo: { 'notes.test@val': '1 if in' } })
    connection.notes.test = ['val', 'other']
    plugin.checkAwards(connection)
    assert.strictEqual('test', connection.results.get('karma').pass[0])
  })

  it('in operator mismatch (non-array)', () => {
    connection.results.add('karma', { todo: { 'notes.test@val': '1 if in' } })
    connection.notes.test = 'notval'
    plugin.checkAwards(connection)
    const k = connection.results.get('karma')
    assert.ok(!k.pass || k.pass.length === 0)
  })

  it('in operator array mismatch', () => {
    connection.results.add('karma', { todo: { 'notes.test@val': '1 if in' } })
    connection.notes.test = ['other']
    plugin.checkAwards(connection)
    const k = connection.results.get('karma')
    assert.ok(!k.pass || k.pass.length === 0)
  })

  it('unknown operator is ignored', () => {
    connection.results.add('karma', { todo: { 'notes.test': '1 if foo bar' } })
    connection.notes.test = 'abcd'
    plugin.checkAwards(connection)
    const k = connection.results.get('karma')
    assert.ok(!k.pass || k.pass.length === 0)
  })

  it('truthy note without if/wants condition is awarded', () => {
    connection.results.add('karma', { todo: { 'notes.test': '1' } })
    connection.notes.test = 'something'
    plugin.checkAwards(connection)
    assert.strictEqual('test', connection.results.get('karma').pass[0])
  })

  it('in operator reads wants from bits[4] when no @wants in key', () => {
    connection.results.add('karma', {
      todo: { 'notes.test': '1 if in list val' },
    })
    connection.notes.test = ['other', 'val']
    plugin.checkAwards(connection)
    assert.strictEqual('test', connection.results.get('karma').pass[0])
  })

  it('falsy note fails truth test', () => {
    connection.results.add('karma', { todo: { 'notes.test': '1' } })
    connection.notes.test = 0
    plugin.checkAwards(connection)
    const k = connection.results.get('karma')
    assert.ok(!k.pass || k.pass.length === 0)
  })

  it('wants mismatch is not awarded', () => {
    connection.results.add('karma', { todo: { 'notes.test@val': '1' } })
    connection.notes.test = 'notval'
    plugin.checkAwards(connection)
    const k = connection.results.get('karma')
    assert.ok(!k.pass || k.pass.length === 0)
  })
})

describe('apply_award', () => {
  let plugin, connection
  beforeEach(() => {
    ;({ plugin, connection } = _setUp())
    connection.results.add(plugin, { score: 0 })
  })

  it('handles non-numeric award with error log', () => {
    let called = false
    connection.logerror = () => {
      called = true
    }
    plugin.applyAward(connection, 'test', 'NaN')
    assert.ok(called)
  })

  it('trims notes. prefix', () => {
    plugin.applyAward(connection, 'notes.test', 1)
    assert.strictEqual('test', connection.results.get('karma').pass[0])
  })

  it('trims results. prefix', () => {
    plugin.applyAward(connection, 'results.test', 1)
    assert.strictEqual('test', connection.results.get('karma').pass[0])
  })

  it('trims transaction.results. prefix', () => {
    plugin.applyAward(connection, 'transaction.results.test', 1)
    assert.strictEqual('test', connection.results.get('karma').pass[0])
  })

  it('trims rcpt_to. phase prefix', () => {
    plugin.applyAward(connection, 'results.rcpt_to.qmd', 1)
    assert.strictEqual('qmd', connection.results.get('karma').pass[0])
  })

  it('trims mail_from. phase prefix', () => {
    plugin.applyAward(connection, 'results.mail_from.something', 1)
    assert.strictEqual('something', connection.results.get('karma').pass[0])
  })

  it('trims connect. phase prefix', () => {
    plugin.applyAward(connection, 'results.connect.rdns', 1)
    assert.strictEqual('rdns', connection.results.get('karma').pass[0])
  })

  it('trims data. phase prefix', () => {
    plugin.applyAward(connection, 'results.data.headers', -1)
    assert.strictEqual('headers', connection.results.get('karma').fail[0])
  })

  it('negative award goes to fail', () => {
    plugin.applyAward(connection, 'notes.test', -1)
    assert.strictEqual('test', connection.results.get('karma').fail[0])
  })

  it('keeps bare names with no recognized prefix', () => {
    plugin.applyAward(connection, 'bare_key', 1)
    assert.strictEqual('bare_key', connection.results.get('karma').pass[0])
  })
})

describe('check_syntax_RcptTo', () => {
  let plugin, connection
  beforeEach(() => ({ plugin, connection } = _setUp()))

  it('valid RCPT TO syntax is accepted', () => {
    connection.currentLine = 'RCPT TO:<user@example.com>'
    plugin.checkSyntaxRcptto(connection)
    assert.strictEqual(undefined, connection.results.get('karma'))
  })

  it('illegal space in RCPT TO is flagged', () => {
    connection.currentLine = 'RCPT TO: <user@example.com>'
    plugin.checkSyntaxRcptto(connection)
    assert.strictEqual(
      'rfc5321.RcptTo',
      connection.results.get('karma').fail[0],
    )
  })
})

describe('apply_tarpit', () => {
  let plugin, connection
  beforeEach(() => ({ plugin, connection } = _setUp()))

  it('disabled tarpit calls next immediately', async () => {
    await new Promise((resolve) =>
      plugin.applyTarpit(connection, 'connect', 0, resolve),
    )
  })

  it('tarpit enabled, score=0 skips delay', async () => {
    plugin.cfg.tarpit = { max: 1, delay: 0 }
    await new Promise((resolve) =>
      plugin.applyTarpit(connection, 'connect', 0, resolve),
    )
  })

  it('tarpit enabled, positive score skips delay', async () => {
    plugin.cfg.tarpit = { max: 1, delay: 0 }
    await new Promise((resolve) =>
      plugin.applyTarpit(connection, 'connect', 1, resolve),
    )
  })

  it('tarpit enabled, score=-1 delays then calls next', async () => {
    plugin.cfg.tarpit = { max: 1, delay: 0 }
    const beforeAll = Date.now()
    await new Promise((resolve) =>
      plugin.applyTarpit(connection, 'connect', -1, resolve),
    )
    assert.ok(Date.now() >= beforeAll)
  })

  it('delay is capped at max', async () => {
    plugin.cfg.tarpit = { max: 1, delay: 0 }
    await new Promise((resolve) =>
      plugin.applyTarpit(connection, 'connect', -2, resolve),
    )
  })

  it('connection-level score used when score arg is undefined', async () => {
    plugin.cfg.tarpit = { max: 1, delay: 0 }
    connection.results.add(plugin, { score: -2 })
    await new Promise((resolve) =>
      plugin.applyTarpit(connection, 'connect', -2, resolve),
    )
  })

  it('static delay is used when tarpit.delay is set', async () => {
    plugin.cfg.tarpit = { max: 5, delay: 0.001 } // 1ms static
    const start = Date.now()
    await new Promise((resolve) =>
      plugin.applyTarpit(connection, 'connect', -1, resolve),
    )
    assert.ok(Date.now() - start < 500) // completed without excessive wait
  })

  it('MSA port routes through tarpit_delay_msa', async () => {
    plugin.cfg.tarpit = { max: 5, maxMsa: 2 }
    connection.results.add('karma', { good: 0, bad: 0 })
    connection.local.port = 587
    await new Promise((resolve) =>
      plugin.applyTarpit(connection, 'ehlo', -3, resolve),
    )
  })

  it('reset_transaction hook is not delayed', async () => {
    plugin.cfg.tarpit = { max: 5, delay: 1 }
    const start = Date.now()
    await new Promise((resolve) =>
      plugin.applyTarpit(connection, 'reset_transaction', -10, resolve),
    )
    assert.ok(Date.now() - start < 500)
  })

  it('queue hook is not delayed', async () => {
    plugin.cfg.tarpit = { max: 5, delay: 1 }
    const start = Date.now()
    await new Promise((resolve) =>
      plugin.applyTarpit(connection, 'queue', -10, resolve),
    )
    assert.ok(Date.now() - start < 500)
  })
})

describe('tarpit_delay_msa', () => {
  let plugin, connection
  beforeEach(() => {
    ;({ plugin, connection } = _setUp())
    plugin.cfg.tarpit = { max: 5, maxMsa: 2 }
  })

  it('delay is capped at max_msa with no history', () => {
    connection.results.add('karma', { good: 0, bad: 0 })
    const k = connection.results.get('karma')
    assert.strictEqual(2, plugin.tarpitDelayMsa(connection, 3, k))
  })

  it('good history reduces delay', () => {
    connection.results.add('karma', { good: 5, bad: 0 })
    const k = connection.results.get('karma')
    assert.strictEqual(1, plugin.tarpitDelayMsa(connection, 3, k))
  })

  it('positive ASN score reduces delay', () => {
    connection.results.add('karma', { good: 0, bad: 0 })
    connection.results.add('asn', { asn: 1234, asnScore: 10 })
    const k = connection.results.get('karma')
    assert.strictEqual(1, plugin.tarpitDelayMsa(connection, 3, k))
  })
})

describe('should_we_deny', () => {
  let plugin, connection
  beforeEach(() => ({ plugin, connection } = _setUp()))

  it('no karma results calls next cleanly', async () => {
    const [rc] = await new Promise((resolve) =>
      plugin.shouldWeDeny((...args) => resolve(args), connection, 'connect'),
    )
    assert.strictEqual(undefined, rc)
  })

  it('undefined score (NaN) resets and calls next', async () => {
    connection.results.add(plugin, { test: 'blah' })
    const [rc] = await new Promise((resolve) =>
      plugin.shouldWeDeny((...args) => resolve(args), connection, 'connect'),
    )
    assert.strictEqual(undefined, rc)
  })

  it('invalid score string (NaN) resets and calls next', async () => {
    connection.results.add(plugin, { score: 'blah' })
    const [rc] = await new Promise((resolve) =>
      plugin.shouldWeDeny((...args) => resolve(args), connection, 'connect'),
    )
    assert.strictEqual(undefined, rc)
  })

  it('score above threshold passes through', async () => {
    plugin.cfg.tarpit = { max: 1, delay: 0 }
    connection.results.add(plugin, { score: -1 })
    const [rc] = await new Promise((resolve) =>
      plugin.shouldWeDeny((...args) => resolve(args), connection, 'connect'),
    )
    assert.strictEqual(undefined, rc)
  })

  it('score below threshold on deny hook issues DENY', async () => {
    plugin.cfg.tarpit = { max: 1, delay: 0 }
    plugin.denyHooks = ['connect']
    connection.results.add(plugin, { score: -6 })
    const [rc, msg] = await new Promise((resolve) =>
      plugin.shouldWeDeny((...args) => resolve(args), connection, 'connect'),
    )
    assert.strictEqual(constants.DENY, rc)
    assert.ok(msg)
  })

  it('score below threshold on non-deny hook passes through', async () => {
    plugin.cfg.tarpit = { max: 1, delay: 0 }
    plugin.denyHooks = ['helo']
    connection.results.add(plugin, { score: -6 })
    const [rc] = await new Promise((resolve) =>
      plugin.shouldWeDeny((...args) => resolve(args), connection, 'connect'),
    )
    assert.strictEqual(undefined, rc)
  })

  it('custom negative threshold is used when configured', async () => {
    plugin.cfg.tarpit = { max: 1, delay: 0 }
    plugin.cfg.thresholds = { negative: -3 }
    plugin.denyHooks = ['connect']
    connection.results.add(plugin, { score: -4 })
    const [rc] = await new Promise((resolve) =>
      plugin.shouldWeDeny((...args) => resolve(args), connection, 'connect'),
    )
    assert.strictEqual(constants.DENY, rc)
  })

  it('custom deny message has score interpolated', async () => {
    plugin.cfg.tarpit = { max: 1, delay: 0 }
    plugin.cfg.deny = { message: 'bad score {score} for {uuid}' }
    plugin.denyHooks = ['connect']
    connection.results.add(plugin, { score: -6 })
    const [rc, msg] = await new Promise((resolve) =>
      plugin.shouldWeDeny((...args) => resolve(args), connection, 'connect'),
    )
    assert.strictEqual(constants.DENY, rc)
    assert.ok(msg.includes('-6'))
  })

  it('cached DENYSOFT yields DENYSOFT, not DENY', async () => {
    plugin.cfg.tarpit = { max: 1, delay: 0 }
    plugin.denyHooks = ['data']
    connection.results.add(plugin, {
      score: -6,
      denyRc: constants.DENYSOFT,
    })
    const [rc, msg] = await new Promise((resolve) =>
      plugin.shouldWeDeny((...args) => resolve(args), connection, 'data'),
    )
    assert.strictEqual(constants.DENYSOFT, rc)
    assert.ok(msg)
  })

  it('cached DENY still yields DENY', async () => {
    plugin.cfg.tarpit = { max: 1, delay: 0 }
    plugin.denyHooks = ['data']
    connection.results.add(plugin, {
      score: -6,
      denyRc: constants.DENY,
    })
    const [rc] = await new Promise((resolve) =>
      plugin.shouldWeDeny((...args) => resolve(args), connection, 'data'),
    )
    assert.strictEqual(constants.DENY, rc)
  })

  it('rspamd DENYSOFT intercept then deny hook yields DENYSOFT end-to-end', async () => {
    plugin.cfg.tarpit = { max: 1, delay: 0 }
    plugin.denyHooks = ['queue']
    plugin.denyExcludePlugins = []
    plugin.denyExcludeHooks = []
    plugin.rspamdDenyAsns = []

    // simulate rspamd's intercepted DENYSOFT
    plugin.hookDeny(() => {}, connection, [
      constants.DENYSOFT,
      'Try again later',
      'rspamd',
      '',
      '',
      'data_post',
    ])
    // additional negative score from elsewhere to push below threshold
    connection.results.incr(plugin, { score: -5 })

    const [rc] = await new Promise((resolve) =>
      plugin.shouldWeDeny((...args) => resolve(args), connection, 'queue'),
    )
    assert.strictEqual(constants.DENYSOFT, rc)
  })
})

describe('result_as_array', () => {
  let plugin
  beforeEach(() => ({ plugin } = _setUp()))

  it('wraps string in array', () => {
    assert.deepStrictEqual(['hello'], plugin.resultAsArray('hello'))
  })

  it('wraps number in array', () => {
    assert.deepStrictEqual([42], plugin.resultAsArray(42))
  })

  it('wraps boolean in array', () => {
    assert.deepStrictEqual([true], plugin.resultAsArray(true))
  })

  it('returns array as-is', () => {
    assert.deepStrictEqual([1, 2, 3], plugin.resultAsArray([1, 2, 3]))
  })

  it('converts object values to array', () => {
    assert.deepStrictEqual([1, 2], plugin.resultAsArray({ a: 1, b: 2 }))
  })

  it('unknown type calls loginfo and returns value', () => {
    let called = false
    plugin.loginfo = () => {
      called = true
    }
    const result = plugin.resultAsArray(undefined)
    assert.ok(called)
    assert.strictEqual(undefined, result)
  })
})

describe('check_result_equal', () => {
  let plugin, connection
  beforeEach(() => ({ plugin, connection } = _setUp()))

  it('matching value is scored', () => {
    plugin.checkResultEqual(
      ['clean'],
      makeAward({ value: 'clean', award: 2 }),
      connection,
    )
    assert.strictEqual(2, connection.results.store.karma.score)
    assert.strictEqual(1, connection.results.store.karma.awards[0])
  })

  it('non-matching value is not scored', () => {
    plugin.checkResultEqual(
      ['clean'],
      makeAward({ value: 'dirty' }),
      connection,
    )
    assert.strictEqual(undefined, connection.results.store.karma)
  })

  it('value "true" matches any truthy element', () => {
    plugin.checkResultEqual(
      ['anything'],
      makeAward({ value: 'true', award: 1 }),
      connection,
    )
    assert.strictEqual(1, connection.results.store.karma.score)
  })

  it('value "true" does not match falsy element', () => {
    plugin.checkResultEqual(
      [null],
      makeAward({ value: 'true', award: 1 }),
      connection,
    )
    assert.strictEqual(undefined, connection.results.store.karma)
  })
})

describe('check_result_gt', () => {
  let plugin, connection
  beforeEach(() => ({ plugin, connection } = _setUp()))

  it('value above threshold is scored', () => {
    plugin.checkResultGt(
      [4],
      makeAward({ id: 5, operator: 'gt', value: 3, award: 3 }),
      connection,
    )
    assert.strictEqual(3, connection.results.store.karma.score)
    assert.strictEqual(5, connection.results.store.karma.awards[0])
  })

  it('value at threshold is not scored', () => {
    plugin.checkResultGt(
      [3],
      makeAward({ operator: 'gt', value: 3 }),
      connection,
    )
    assert.strictEqual(undefined, connection.results.store.karma)
  })
})

describe('check_result_lt', () => {
  let plugin, connection
  beforeEach(() => ({ plugin, connection } = _setUp()))

  it('value below threshold is scored', () => {
    plugin.checkResultLt(
      [4],
      makeAward({ id: 2, operator: 'lt', value: 5, award: 3 }),
      connection,
    )
    assert.strictEqual(3, connection.results.store.karma.score)
    assert.strictEqual(2, connection.results.store.karma.awards[0])
  })

  it('value at threshold is not scored', () => {
    plugin.checkResultLt(
      [4],
      makeAward({ operator: 'lt', value: 3 }),
      connection,
    )
    assert.strictEqual(undefined, connection.results.store.karma)
  })
})

describe('check_result_match', () => {
  let plugin, connection
  beforeEach(() => ({ plugin, connection } = _setUp()))

  it('matching pattern is scored', () => {
    plugin.checkResultMatch(
      ['isphishing'],
      makeAward({ value: 'phish', award: 2 }),
      connection,
    )
    assert.strictEqual(2, connection.results.store.karma.score)
  })

  it('non-matching pattern is not scored', () => {
    plugin.checkResultMatch(
      ['clean'],
      makeAward({ value: 'dirty' }),
      connection,
    )
    assert.strictEqual(undefined, connection.results.store.karma)
  })

  it('partial FCrDNS match is scored', () => {
    plugin.checkResultMatch(
      ['mail-yk0-f182.google.com'],
      makeAward({ id: 89, value: 'google.com', award: 2 }),
      connection,
    )
    assert.strictEqual(2, connection.results.store.karma.score)
    assert.strictEqual(89, connection.results.store.karma.awards[0])
  })
})

describe('check_result_length', () => {
  let plugin, connection
  beforeEach(() => ({ plugin, connection } = _setUp()))

  const base = { operator: 'length', reason: 'testing' }

  it('eq match on array length is scored', () => {
    plugin.checkResultLength(
      ['a', 'b', 'c'],
      makeAward({ ...base, value: 'eq 3' }),
      connection,
    )
    assert.strictEqual(2, connection.results.store.karma.score)
  })

  it('eq mismatch is not scored', () => {
    plugin.checkResultLength(
      ['a', 'b'],
      makeAward({ ...base, value: 'eq 3' }),
      connection,
    )
    assert.strictEqual(undefined, connection.results.store.karma)
  })

  it('gt match is scored', () => {
    plugin.checkResultLength(
      ['a', 'b', 'c', 'd'],
      makeAward({ ...base, value: 'gt 3' }),
      connection,
    )
    assert.strictEqual(2, connection.results.store.karma.score)
  })

  it('gt mismatch (at threshold) is not scored', () => {
    plugin.checkResultLength(
      ['a', 'b', 'c'],
      makeAward({ ...base, value: 'gt 3' }),
      connection,
    )
    assert.strictEqual(undefined, connection.results.store.karma)
  })

  it('lt match is scored', () => {
    plugin.checkResultLength(
      ['a', 'b'],
      makeAward({ ...base, value: 'lt 3' }),
      connection,
    )
    assert.strictEqual(2, connection.results.store.karma.score)
  })

  it('lt mismatch (at threshold) is not scored', () => {
    plugin.checkResultLength(
      ['a', 'b', 'c'],
      makeAward({ ...base, value: 'lt 3' }),
      connection,
    )
    assert.strictEqual(undefined, connection.results.store.karma)
  })

  it('gt 0 fires when a single value is present', () => {
    plugin.checkResultLength(
      ['dnsbl.sorbs.net'],
      makeAward({ ...base, value: 'gt 0' }),
      connection,
    )
    assert.strictEqual(2, connection.results.store.karma.score)
  })

  it('invalid operator is recorded as error', () => {
    plugin.checkResultLength(
      ['a'],
      makeAward({ ...base, value: 'invalid 3' }),
      connection,
    )
    assert.ok(connection.results.store.karma?.err?.length > 0)
  })
})

describe('check_result_exists', () => {
  let plugin, connection
  beforeEach(() => ({ plugin, connection } = _setUp()))

  it('non-empty result is scored', () => {
    plugin.checkResultExists(
      ['3'],
      makeAward({ operator: 'exists', value: 'any' }),
      connection,
    )
    assert.strictEqual(2, connection.results.store.karma.score)
  })

  it('empty result is not scored', () => {
    plugin.checkResultExists(
      [],
      makeAward({ operator: 'exists', value: '' }),
      connection,
    )
    assert.strictEqual(undefined, connection.results.store.karma)
  })

  it('invalid operator is recorded as error', () => {
    plugin.checkResultExists(
      ['item'],
      makeAward({ operator: 'exists', value: 'invalid' }),
      connection,
    )
    assert.ok(connection.results.store.karma?.err?.length > 0)
  })
})

describe('check_result_asn', () => {
  let plugin, connection
  beforeEach(() => ({ plugin, connection } = _setUp()))

  it('returns early when no asn_awards configured', () => {
    plugin.checkResultAsn('1234', connection)
    assert.strictEqual(undefined, connection.results.store.karma)
  })

  it('returns early when ASN not in asn_awards', () => {
    plugin.cfg.asnAwards = { 5678: -2 }
    plugin.checkResultAsn('1234', connection)
    assert.strictEqual(undefined, connection.results.store.karma)
  })

  it('scores matching ASN', () => {
    plugin.cfg.asnAwards = { 1234: -3 }
    connection.results.add(plugin, { score: 0 })
    plugin.checkResultAsn('1234', connection)
    assert.strictEqual(-3, connection.results.store.karma.score)
    assert.ok(connection.results.store.karma.fail.includes('asn_awards'))
  })
})

describe('preparse_result_awards', () => {
  let plugin
  beforeEach(() => ({ plugin } = _setUp()))

  it('organizes awards by plugin and property', () => {
    plugin.cfg.resultAwards = {
      1: 'geoip | country | equals | CN | -2 | spam country | 0',
      2: 'geoip | distance | gt | 4000 | -1 | too far | 0',
    }
    plugin.preparseResultAwards()
    assert.ok(plugin.resultAwards.geoip)
    assert.ok(plugin.resultAwards.geoip.country)
    assert.strictEqual(1, plugin.resultAwards.geoip.country.length)
    assert.strictEqual('equals', plugin.resultAwards.geoip.country[0].operator)
    assert.ok(plugin.resultAwards.geoip.distance)
    assert.strictEqual('gt', plugin.resultAwards.geoip.distance[0].operator)
  })

  it('stores originating plugin name on each award', () => {
    plugin.cfg.resultAwards = {
      1: 'auth | fail | equals | true | -1 | bad auth | 0',
    }
    plugin.preparseResultAwards()
    assert.strictEqual('auth', plugin.resultAwards.auth.fail[0].plugin)
  })
})

describe('check_result', () => {
  let plugin, connection
  beforeEach(() => ({ plugin, connection } = _setUp()))

  it('geoip country is scored', () => {
    plugin.cfg.resultAwards = { 1: 'geoip | country | equals | CN | 2' }
    plugin.preparseResultAwards()
    connection.results.add({ name: 'geoip' }, { country: 'CN' })
    plugin.checkResult(
      connection,
      '{"plugin":"geoip","result":{"country":"CN"}}',
    )
    assert.strictEqual(2, connection.results.store.karma.score)
    assert.strictEqual('1', connection.results.store.karma.awards[0])
  })

  it('dnsbl listing is scored', () => {
    plugin.cfg.resultAwards = {
      2: 'dnsbl | fail | equals | dnsbl.sorbs.net | -5',
    }
    plugin.preparseResultAwards()
    connection.results.add({ name: 'dnsbl' }, { fail: 'dnsbl.sorbs.net' })
    plugin.checkResult(
      connection,
      '{"plugin":"dnsbl","result":{"fail":"dnsbl.sorbs.net"}}',
    )
    assert.strictEqual(-5, connection.results.store.karma.score)
  })

  it('emit key is skipped', () => {
    plugin.resultAwards = {}
    plugin.checkResult(
      connection,
      '{"plugin":"testplugin","result":{"emit":true}}',
    )
    assert.strictEqual(undefined, connection.results.store.karma)
  })

  it('unknown plugin is skipped', () => {
    plugin.resultAwards = {}
    plugin.checkResult(
      connection,
      '{"plugin":"unknown","result":{"pass":"test"}}',
    )
    assert.strictEqual(undefined, connection.results.store.karma)
  })

  it('match operator is dispatched', () => {
    plugin.cfg.resultAwards = { 3: 'dnsbl | fail | match | sorbs | -3' }
    plugin.preparseResultAwards()
    plugin.checkResult(
      connection,
      '{"plugin":"dnsbl","result":{"fail":"dnsbl.sorbs.net"}}',
    )
    assert.strictEqual(-3, connection.results.store.karma.score)
  })

  it('lt operator is dispatched', () => {
    plugin.cfg.resultAwards = { 4: 'geoip | distance | lt | 1000 | 1' }
    plugin.preparseResultAwards()
    plugin.checkResult(
      connection,
      '{"plugin":"geoip","result":{"distance":500}}',
    )
    assert.strictEqual(1, connection.results.store.karma.score)
  })

  it('gt operator is dispatched', () => {
    plugin.cfg.resultAwards = { 5: 'geoip | distance | gt | 3000 | -1' }
    plugin.preparseResultAwards()
    plugin.checkResult(
      connection,
      '{"plugin":"geoip","result":{"distance":5000}}',
    )
    assert.strictEqual(-1, connection.results.store.karma.score)
  })

  it('length operator is dispatched', () => {
    plugin.cfg.resultAwards = { 6: 'dnsbl | fail | length | gt 0 | -2' }
    plugin.preparseResultAwards()
    plugin.checkResult(
      connection,
      '{"plugin":"dnsbl","result":{"fail":"dnsbl.sorbs.net"}}',
    )
    assert.strictEqual(-2, connection.results.store.karma.score)
  })

  it('empty object result is skipped', () => {
    plugin.cfg.resultAwards = { 1: 'geoip | country | equals | CN | 2' }
    plugin.preparseResultAwards()
    plugin.checkResult(
      connection,
      '{"plugin":"geoip","result":{"country":{}}}',
    )
    assert.strictEqual(undefined, connection.results.store.karma)
  })

  it('empty string result is skipped', () => {
    plugin.cfg.resultAwards = { 1: 'geoip | country | equals | CN | 2' }
    plugin.preparseResultAwards()
    plugin.checkResult(
      connection,
      '{"plugin":"geoip","result":{"country":""}}',
    )
    assert.strictEqual(undefined, connection.results.store.karma)
  })

  it('empty array result is skipped', () => {
    plugin.cfg.resultAwards = { 1: 'geoip | fail | equals | CN | 2' }
    plugin.preparseResultAwards()
    plugin.checkResult(connection, '{"plugin":"geoip","result":{"fail":[]}}')
    assert.strictEqual(undefined, connection.results.store.karma)
  })

  it('asn result is routed to check_result_asn', () => {
    let called = false
    plugin.checkResultAsn = () => {
      called = true
    }
    plugin.resultAwards = {}
    plugin.checkResult(
      connection,
      '{"plugin":"geoip","result":{"asn":"1234"}}',
    )
    assert.ok(called)
  })

  it('malformed JSON does not throw', () => {
    plugin.resultAwards = {}
    let errLogged = false
    connection.logerror = () => {
      errLogged = true
    }
    assert.doesNotThrow(() => plugin.checkResult(connection, 'not json {{{'))
    assert.ok(errLogged)
  })

  it('non-object payload is ignored', () => {
    plugin.resultAwards = {}
    assert.doesNotThrow(() => plugin.checkResult(connection, '"a string"'))
    assert.doesNotThrow(() => plugin.checkResult(connection, 'null'))
    assert.doesNotThrow(() => plugin.checkResult(connection, '42'))
  })

  it('payload missing plugin field is ignored', () => {
    plugin.resultAwards = {}
    assert.doesNotThrow(() =>
      plugin.checkResult(connection, '{"result":{"fail":"x"}}'),
    )
  })

  it('invalid regex in award does not throw', () => {
    plugin.cfg.resultAwards = { 1: 'dnsbl | fail | match | [unclosed | -1' }
    plugin.preparseResultAwards()
    assert.doesNotThrow(() =>
      plugin.checkResult(
        connection,
        '{"plugin":"dnsbl","result":{"fail":"x"}}',
      ),
    )
    assert.ok(connection.results.store.karma?.err?.length > 0)
  })

  it('repeated auth-plugin events are scored more than once', () => {
    plugin.cfg.resultAwards = { 1: 'auth | fail | equals | true | -1' }
    plugin.preparseResultAwards()
    const payload = '{"plugin":"auth","result":{"fail":true}}'
    plugin.checkResult(connection, payload)
    plugin.checkResult(connection, payload)
    assert.strictEqual(-2, connection.results.store.karma.score)
  })
})

describe('check_spammy_tld', () => {
  let plugin, connection
  beforeEach(() => ({ plugin, connection } = _setUp()))

  it('.top TLD is scored', () => {
    plugin.cfg.spammyTlds = { top: -3 }
    plugin.checkSpammyTld(
      new Address('spamy@er7diogt.rrnsale.top'),
      connection,
    )
    assert.strictEqual(-3, connection.results.store.karma.score)
    assert.strictEqual('spammy.TLD', connection.results.store.karma.fail[0])
  })

  it('.rocks TLD is scored', () => {
    plugin.cfg.spammyTlds = { rocks: '-2' }
    plugin.checkSpammyTld(new Address('spamy@foo.rocks'), connection)
    assert.strictEqual(-2, connection.results.store.karma.score)
  })

  it('null sender (bounce) is skipped', () => {
    plugin.cfg.spammyTlds = { top: -3 }
    plugin.checkSpammyTld(new Address('<>'), connection)
    assert.strictEqual(undefined, connection.results.store.karma)
  })

  it('non-spammy TLD is not scored', () => {
    plugin.cfg.spammyTlds = { top: -3 }
    plugin.checkSpammyTld(new Address('user@example.com'), connection)
    assert.strictEqual(undefined, connection.results.store.karma)
  })

  it('sa.com suffix matches *.sa.com sender', () => {
    plugin.cfg.spammyTlds = { 'sa.com': -3 }
    plugin.checkSpammyTld(new Address('spam@phish.sa.com'), connection)
    assert.strictEqual(-3, connection.results.store.karma.score)
    assert.strictEqual('spammy.TLD', connection.results.store.karma.fail[0])
  })

  it('deep subdomain matches sa.com suffix', () => {
    plugin.cfg.spammyTlds = { 'sa.com': -3 }
    plugin.checkSpammyTld(new Address('spam@a.b.sa.com'), connection)
    assert.strictEqual(-3, connection.results.store.karma.score)
  })

  it('most-specific suffix wins over broader TLD', () => {
    plugin.cfg.spammyTlds = { 'sa.com': -3, com: -1 }
    plugin.checkSpammyTld(new Address('spam@phish.sa.com'), connection)
    assert.strictEqual(-3, connection.results.store.karma.score)
  })

  it('sa.com suffix does not match unrelated .com sender', () => {
    plugin.cfg.spammyTlds = { 'sa.com': -3 }
    plugin.checkSpammyTld(new Address('user@example.com'), connection)
    assert.strictEqual(undefined, connection.results.store.karma)
  })
})

describe('tls', () => {
  let plugin, connection
  beforeEach(() => ({ plugin, connection } = _setUp()))

  it('unconfigured TLS does nothing', async () => {
    connection.tls.enabled = true
    connection.currentLine = 'MAIL FROM:<foo@test.com>'
    await new Promise((resolve) =>
      plugin.hookMail(resolve, connection, [new Address('foo@test.com')]),
    )
    assert.strictEqual(undefined, connection.results.store.karma)
  })

  it('enabled TLS is scored positively', async () => {
    plugin.cfg.tls = { set: 2, unset: -4 }
    connection.tls.enabled = true
    connection.currentLine = 'MAIL FROM:<foo@test.com>'
    await new Promise((resolve) =>
      plugin.hookMail(resolve, connection, [new Address('foo@test.com')]),
    )
    assert.strictEqual(2, connection.results.store.karma.score)
  })

  it('disabled TLS is scored negatively', async () => {
    plugin.cfg.tls = { set: 2, unset: -4 }
    connection.tls.enabled = false
    connection.currentLine = 'MAIL FROM:<foo@test.com>'
    await new Promise((resolve) =>
      plugin.hookMail(resolve, connection, [new Address('foo@test.com')]),
    )
    assert.strictEqual(-4, connection.results.store.karma.score)
  })
})

describe('skipping hooks', () => {
  let plugin, connection
  beforeEach(() => ({ plugin, connection } = _setUp()))

  it('notes.disable_karma skips all hooks', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    connection.notes.disableKarma = true
    function next(rc) {
      assert.strictEqual(undefined, rc)
    }
    function last(rc) {
      assert.strictEqual(undefined, rc)
      done()
    }

    plugin.hookDeny(next, connection)
    plugin.hookConnect(next, connection)
    plugin.hookEhlo(next, connection)
    plugin.hookVrfy(next, connection)
    plugin.hookNoop(next, connection)
    plugin.hookData(next, connection)
    plugin.hookQueue(next, connection)
    plugin.hookQueueOutbound(next, connection)
    plugin.hookResetTransaction(next, connection)
    plugin.hookUnrecognizedCommand(last, connection, ['foo'])

}))

  it('private IP skips all hooks', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    connection.remote.isPrivate = true
    function next(rc) {
      assert.strictEqual(undefined, rc)
    }
    function last(rc) {
      assert.strictEqual(undefined, rc)
      done()
    }

    plugin.hookDeny(next, connection)
    plugin.hookConnect(next, connection)
    plugin.hookEhlo(next, connection)
    plugin.hookVrfy(next, connection)
    plugin.hookNoop(next, connection)
    plugin.hookData(next, connection)
    plugin.hookQueue(next, connection)
    plugin.hookQueueOutbound(next, connection)
    plugin.hookResetTransaction(next, connection)
    plugin.hookUnrecognizedCommand(last, connection, ['foo'])

}))
})

describe('hook_connect', () => {
  let plugin, connection
  beforeEach(() => ({ plugin, connection } = _setUp()))

  it('calls should_we_deny', async () => {
    const [rc] = await new Promise((resolve) =>
      plugin.hookConnect((...args) => resolve(args), connection),
    )
    assert.strictEqual(undefined, rc)
  })

  it('calls check_asn when ASN key is present', () => {
    let called = false
    plugin.checkAsn = () => {
      called = true
    }
    plugin.cfg.asn = { enable: true }
    connection.results.add('asn', { asn: 1234 })
    plugin.hookConnect(stub, connection)
    assert.ok(called)
  })
})

describe('hook_mail', () => {
  let plugin, connection
  beforeEach(() => ({ plugin, connection } = _setUp()))

  it('invalid MAIL FROM syntax is flagged', async () => {
    connection.currentLine = 'MAIL FROM: <user@example.com>'
    await new Promise((resolve) =>
      plugin.hookMail(resolve, connection, [
        new Address('<user@example.com>'),
      ]),
    )
    assert.strictEqual(
      'rfc5321.MailFrom',
      connection.results.get('karma').fail[0],
    )
  })

  it('valid MAIL FROM syntax is accepted', async () => {
    connection.currentLine = 'MAIL FROM:<user@example.com>'
    await new Promise((resolve) =>
      plugin.hookMail(resolve, connection, [
        new Address('<user@example.com>'),
      ]),
    )
    assert.strictEqual(undefined, connection.results.get('karma'))
  })
})

describe('hook_rcpt', () => {
  let plugin, connection
  beforeEach(() => ({ plugin, connection } = _setUp()))

  it('matching from/rcpt user is flagged', async () => {
    connection.transaction.mailFrom = new Address('<user@example.com>')
    connection.currentLine = 'RCPT TO:<user@other.com>'
    await new Promise((resolve) =>
      plugin.hookRcpt(resolve, connection, [new Address('<user@other.com>')]),
    )
    assert.ok(connection.results.get('karma').fail.includes('env_user_match'))
  })
})

describe('hook_rcpt_ok', () => {
  let plugin, connection
  beforeEach(() => ({ plugin, connection } = _setUp()))

  it('matching from/rcpt user is flagged', async () => {
    connection.transaction.mailFrom = new Address('<user@example.com>')
    connection.currentLine = 'RCPT TO:<user@other.com>'
    await new Promise((resolve) =>
      plugin.hookRcptOk(resolve, connection, new Address('<user@other.com>')),
    )
    assert.ok(connection.results.get('karma').fail.includes('env_user_match'))
  })
})

describe('hook_queue_outbound', () => {
  let plugin, connection
  beforeEach(() => ({ plugin, connection } = _setUp()))

  it('calls should_we_deny', async () => {
    const [rc] = await new Promise((resolve) =>
      plugin.hookQueueOutbound((...args) => resolve(args), connection),
    )
    assert.strictEqual(undefined, rc)
  })
})

describe('hook_unrecognized_command', () => {
  let plugin, connection
  beforeEach(() => ({ plugin, connection } = _setUp()))

  it('STARTTLS is passed through without penalty', () => {
    let rc
    plugin.hookUnrecognizedCommand(
      (r) => {
        rc = r
      },
      connection,
      ['STARTTLS'],
    )
    assert.strictEqual(undefined, rc)
    assert.strictEqual(undefined, connection.results.store.karma)
  })

  it('authenticating connection is passed through', () => {
    connection.notes.authenticating = true
    let rc
    plugin.hookUnrecognizedCommand(
      (r) => {
        rc = r
      },
      connection,
      ['AUTH'],
    )
    assert.strictEqual(undefined, rc)
  })

  it('unknown command is penalized', () => {
    connection.results.add(plugin, { score: 0 })
    plugin.hookUnrecognizedCommand(stub, connection, ['FROBBLE'])
    assert.strictEqual(-1, connection.results.get('karma').score)
    assert.ok(
      connection.results.get('karma').fail.some((f) => f.includes('FROBBLE')),
    )
  })
})

describe('hook_data_post', () => {
  let plugin, connection
  beforeEach(() => ({ plugin, connection } = _setUp()))

  it('skips private IP', async () => {
    connection.remote.isPrivate = true
    const [rc] = await new Promise((resolve) =>
      plugin.hookDataPost((...args) => resolve(args), connection),
    )
    assert.strictEqual(undefined, rc)
  })

  it('adds X-Haraka-Karma header and calls should_we_deny', async () => {
    connection.results.add(plugin, { score: 1 })
    const [rc] = await new Promise((resolve) =>
      plugin.hookDataPost((...args) => resolve(args), connection),
    )
    assert.strictEqual(undefined, rc)
    assert.ok(connection.transaction.header.get('X-Haraka-Karma'))
  })
})

describe('increment', () => {
  let plugin, connection
  beforeEach(() => {
    ;({ plugin, connection } = _setUp())
    plugin.db = { hIncrBy: () => {} }
  })

  it('calls hIncrBy for IP key', () => {
    let called = 0
    plugin.db.hIncrBy = () => {
      called++
    }
    plugin.increment(connection, 'good', 1)
    assert.strictEqual(1, called)
  })

  it('also increments ASN key when configured', () => {
    let called = 0
    plugin.db.hIncrBy = () => {
      called++
    }
    plugin.cfg.asn = { enable: true }
    connection.results.add('asn', { asn: 1234 })
    plugin.increment(connection, 'good', 1)
    assert.strictEqual(2, called)
  })

  it('does nothing when db is unavailable', () => {
    plugin.db = null
    plugin.increment(connection, 'good', 1) // must not throw
  })
})

describe('hook_disconnect', () => {
  let plugin, connection
  beforeEach(() => {
    ;({ plugin, connection } = _setUp())
    plugin.db = { hIncrBy: () => {} }
    plugin.redisUnsubscribe = () => {}
  })

  it('skips private IP', async () => {
    connection.remote.isPrivate = true
    const [rc] = await new Promise((resolve) =>
      plugin.hookDisconnect((...args) => resolve(args), connection),
    )
    assert.strictEqual(undefined, rc)
  })

  it('increments good for positive score', async () => {
    connection.results.add(plugin, { score: 5 })
    plugin.cfg.thresholds = { positive: 3 }
    let called = 0
    plugin.db.hIncrBy = () => {
      called++
    }
    await new Promise((resolve) => plugin.hookDisconnect(resolve, connection))
    assert.strictEqual(1, called)
  })

  it('increments bad for negative score', async () => {
    connection.results.add(plugin, { score: -1 })
    plugin.cfg.thresholds = { positive: 3 }
    let called = 0
    plugin.db.hIncrBy = () => {
      called++
    }
    await new Promise((resolve) => plugin.hookDisconnect(resolve, connection))
    assert.strictEqual(1, called)
  })

  it('logs error for missing karma results', async () => {
    await new Promise((resolve) => plugin.hookDisconnect(resolve, connection))
    assert.strictEqual(
      'karma results missing',
      connection.results.get('karma').err[0],
    )
  })

  it('no thresholds logs no action', async () => {
    connection.results.add(plugin, { score: 1 })
    plugin.cfg.thresholds = undefined
    await new Promise((resolve) => plugin.hookDisconnect(resolve, connection))
    assert.strictEqual('no action', connection.results.get('karma').msg[0])
  })
})

describe('check_asn', () => {
  let plugin, connection
  beforeEach(() => {
    ;({ plugin, connection } = _setUp())
    plugin.db = {
      hGetAll: () => Promise.resolve({}),
      hIncrBy: () => {},
    }
    plugin.initAsn = () => {}
  })

  it('inits ASN when no history', async () => {
    let called = false
    plugin.initAsn = () => {
      called = true
    }
    plugin.checkAsn(connection, 'as1234')
    await new Promise((resolve) => setTimeout(resolve, 10))
    assert.ok(called)
  })

  it('applies positive ASN score from history', async () => {
    plugin.db.hGetAll = () => Promise.resolve({ good: 10, bad: 0 })
    plugin.checkAsn(connection, 'as1234')
    await new Promise((resolve) => setTimeout(resolve, 10))
    const r = connection.results.get('karma')
    assert.strictEqual(10, r.asnScore)
    assert.ok(r.pass.includes('asn:history'))
  })

  it('applies all_good pass for good history', async () => {
    plugin.db.hGetAll = () => Promise.resolve({ good: 10, bad: 0 })
    plugin.checkAsn(connection, 'as1234')
    await new Promise((resolve) => setTimeout(resolve, 10))
    assert.ok(connection.results.get('karma').pass.includes('asn:all_good'))
  })

  it('applies negative ASN score and all_bad for bad history', async () => {
    plugin.db.hGetAll = () => Promise.resolve({ good: 0, bad: 10 })
    plugin.checkAsn(connection, 'as1234')
    await new Promise((resolve) => setTimeout(resolve, 10))
    const r = connection.results.get('karma')
    assert.strictEqual(-10, r.asnScore)
    assert.ok(r.fail.includes('asn:history'))
    assert.ok(r.fail.includes('asn:all_bad'))
  })

  it('handles Redis error gracefully', async () => {
    plugin.db.hGetAll = () => Promise.reject(new Error('redis error'))
    plugin.checkAsn(connection, 'as1234')
    await new Promise((resolve) => setTimeout(resolve, 10))
    assert.ok(connection.results.get('karma').err)
  })
})

describe('redis helpers', () => {
  let plugin, connection, db

  beforeAll(async () => {
    db = redis.createClient({ url: redisServer.url })
    await db.connect()
  })

  afterAll(async () => {
    await db.quit()
  })

  beforeEach(() => {
    ;({ plugin, connection } = _setUp())
    plugin.db = db
  })

  afterEach(async () => {
    await db.del('karma|test_init_ip', 'as9999')
  })

  it('init_ip writes hash and sets expiry', async () => {
    await plugin.initIp('karma|test_init_ip', '1.2.3.4', 3600)
    const result = await db.hGetAll('karma|test_init_ip')
    assert.strictEqual(result.bad, '0')
    assert.strictEqual(result.good, '0')
    assert.strictEqual(result.connections, '1')
    assert.ok((await db.ttl('karma|test_init_ip')) > 0)
  })

  it('get_asn_key returns key for configured ASN', () => {
    plugin.cfg.asn = { enable: true }
    connection.results.add('asn', { asn: 1234 })
    assert.strictEqual('as1234', plugin.getAsnKey(connection))
  })

  it('get_asn_key returns undefined when asn disabled', () => {
    plugin.cfg.asn = { enable: false }
    connection.results.add('asn', { asn: 1234 })
    assert.strictEqual(undefined, plugin.getAsnKey(connection))
  })

  it('get_asn_key falls back to geoip results', () => {
    plugin.cfg.asn = { enable: true }
    connection.results.add('geoip', { asn: 5678 })
    assert.strictEqual('as5678', plugin.getAsnKey(connection))
  })

  it('get_asn_key returns undefined for NaN asn', () => {
    plugin.cfg.asn = { enable: true }
    connection.results.add('asn', { asn: 'notanumber' })
    assert.strictEqual(undefined, plugin.getAsnKey(connection))
  })

  it('init_asn executes without error', () => {
    plugin.initAsn('as9999', 3600)
  })
})

describe('ip_history_from_redis', () => {
  let plugin, connection, db
  const dbkey = 'karma|127.0.0.1'

  beforeAll(async () => {
    db = redis.createClient({ url: redisServer.url })
    await db.connect()
  })

  afterAll(async () => {
    await db.quit()
  })

  beforeEach(async () => {
    ;({ plugin, connection } = _setUp())
    plugin.db = db
    plugin.cfg.redis = { expireDays: 60 }
    await db.del(dbkey)
  })

  it('inits IP when no history found', async () => {
    await new Promise((resolve) =>
      plugin.ipHistoryFromRedis(resolve, connection),
    )
    const result = await db.hGetAll(dbkey)
    assert.strictEqual(result.connections, '1')
  })

  it('loads good history and sets all_good', async () => {
    await db.hSet(dbkey, { good: 10, bad: 0, connections: 5 })
    await new Promise((resolve) =>
      plugin.ipHistoryFromRedis(resolve, connection),
    )
    const r = connection.results.get('karma')
    assert.strictEqual(r.good, '10')
    assert.strictEqual(r.history, 10)
    assert.ok(r.pass.includes('all_good'))
  })

  it('loads bad history and sets all_bad', async () => {
    await db.hSet(dbkey, { good: 0, bad: 10, connections: 5 })
    await new Promise((resolve) =>
      plugin.ipHistoryFromRedis(resolve, connection),
    )
    assert.ok(connection.results.get('karma').fail.includes('all_bad'))
  })

  it('handles Redis error gracefully', async () => {
    const badDb = redis.createClient()
    badDb.on('error', () => {})
    plugin.db = badDb
    await new Promise((resolve) =>
      plugin.ipHistoryFromRedis(resolve, connection),
    )
    assert.ok(connection.results.get('karma').err)
  })

  it('skips when db is unavailable', async () => {
    plugin.db = null
    await new Promise((resolve) =>
      plugin.ipHistoryFromRedis(resolve, connection),
    )
  })
})

describe('other hooks', () => {
  let plugin, connection
  beforeEach(() => ({ plugin, connection } = _setUp()))

  for (const hookName of [
    'hookHelo',
    'hookEhlo',
    'hookVrfy',
    'hookNoop',
    'hookData',
    'hookQueue',
    'hookResetTransaction',
  ]) {
    it(`${hookName} calls next`, async () => {
      await new Promise((resolve) => plugin[hookName](resolve, connection))
    })
  }
})
