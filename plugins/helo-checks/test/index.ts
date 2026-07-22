const moduleDir = fileURLToPath(new URL('.', import.meta.url))
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, it } from 'vitest'

import { callHook, assertCont, getResult, makePlugin } from '@tarakamail/test-fixtures'

import { setup } from './helpers'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import tlds from '@tarakamail/core/tld'



async function waitFor(predicate, { timeout = 12000, interval = 50 } = {}) {
  const start = Date.now()
  while (Date.now() - start < timeout) {
    if (predicate()) return true
    await new Promise((resolve) => setTimeout(resolve, interval))
  }
  return predicate()
}

const FIXTURES = path.join(moduleDir, 'fixtures')

function makeConfigDir(prefix) {
  fs.mkdirSync(FIXTURES, { recursive: true })
  const dir = fs.mkdtempSync(path.join(FIXTURES, prefix))
  fs.mkdirSync(path.join(dir, 'config'))
  return dir
}

const pluginAt = (configDir) => makePlugin('helo.checks', { configDir, register: false })

describe('register', () => {
  let plugin

  beforeEach(async () => {
    ;({ plugin } = await setup())
  })

  it('init runs on both helo and ehlo', () => {
    assert.ok(plugin.hooks.helo.includes('init'))
    assert.ok(plugin.hooks.ehlo.includes('init'))
  })

  it('registers all expected checks on helo + ehlo', () => {
    const checks = [
      'init',
      'matchRe',
      'bareIp',
      'dynamic',
      'bigCompany',
      'validHostname',
      'rdnsMatch',
      'forwardDns',
      'hostMismatch',
      'literalMismatch',
      'emitLog',
    ]
    assert.deepEqual(plugin.hooks, {
      helo: ['protoMismatchSmtp', ...checks],
      ehlo: ['protoMismatchEsmtp', ...checks],
    })
  })

  it('skips proto_mismatch hooks when check.proto_mismatch=false', async () => {
    await tlds.ready
    const p = makePlugin('helo.checks', { register: false })
    p.config.rootPath = path.join(moduleDir, 'config')
    const realGet = p.config.get.bind(p.config)
    p.config.get = (name, opts, cb) => {
      const cfg = realGet(name, opts, cb)
      if (name === 'helo.checks.ini') cfg.check.protoMismatch = false
      return cfg
    }
    p.register()
    assert.ok(!p.hooks.helo.includes('proto_mismatch_smtp'))
    assert.ok(!p.hooks.ehlo.includes('proto_mismatch_esmtp'))
  })
})

describe('skip_tlds', () => {
  let dir

  beforeEach(() => {
    dir = makeConfigDir('helo-skip-tlds-')
  })

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true })
  })

  const writeIni = (lines) =>
    fs.writeFileSync(path.join(dir, 'config', 'helo.checks.ini'), `${lines.join('\n')}\n`)

  it('defaults to empty (opt-in) when unconfigured', () => {
    const p = pluginAt(dir)
    p.register()
    try {
      assert.deepEqual(p.cfg.skip.tlds, [])
    } finally {
      p.config.stopWatching('helo.checks.ini')
    }
  })

  it('loads [skip] tlds from the ini', () => {
    writeIni(['[skip]', 'tlds[] = internal', 'tlds[] = test'])
    const p = pluginAt(dir)
    p.register()
    try {
      assert.deepEqual(p.cfg.skip.tlds, ['internal', 'test'])
    } finally {
      p.config.stopWatching('helo.checks.ini')
    }
  })

  it('lowercases configured TLDs', () => {
    writeIni(['[skip]', 'tlds[] = LOCAL', 'tlds[] = Corp'])
    const p = pluginAt(dir)
    p.register()
    try {
      assert.deepEqual(p.cfg.skip.tlds, ['local', 'corp'])
    } finally {
      p.config.stopWatching('helo.checks.ini')
    }
  })
})

describe('load_helo_checks_ini', () => {
  let dir

  beforeEach(() => {
    dir = makeConfigDir('helo-ini-')
  })

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true })
  })

  const writeIni = (dynamic) =>
    fs.writeFileSync(
      path.join(dir, 'config', 'helo.checks.ini'),
      `[check]\ndynamic=${dynamic}\n`,
    )

  it('loads cfg from disk', () => {
    writeIni(false)
    const p = pluginAt(dir)
    p.loadHeloChecksIni()
    try {
      assert.equal(p.cfg.check.dynamic, false)
    } finally {
      p.config.stopWatching('helo.checks.ini')
    }
  })

  it('reloads cfg when the ini changes on disk', { timeout: 20000 }, async () => {
    writeIni(false)
    const p = pluginAt(dir)
    p.loadHeloChecksIni()
    assert.equal(p.cfg.check.dynamic, false)

    try {
      await new Promise((resolve) => setTimeout(resolve, 300))
      writeIni(true)
      // haraka-config debounces reloads with a ~5s sedation timer
      const reloaded = await waitFor(() => p.cfg.check.dynamic === true)
      assert.ok(reloaded, `cfg did not reload; dynamic=${p.cfg.check.dynamic}`)
    } finally {
      p.config.stopWatching('helo.checks.ini')
    }
  })
})

describe('default config', () => {
  let plugin

  beforeEach(async () => {
    ;({ plugin } = await setup())
  })

  it('is loaded afterAll register', () => {
    assert.deepEqual(plugin.cfg, {
      main: {},
      skip: {
        privateIp: true,
        whitelist: true,
        relaying: true,
        tlds: [],
      },
      reject: {
        protoMismatch: false,
        matchRe: false,
        bareIp: false,
        dynamic: false,
        bigCompany: false,
        validHostname: false,
        rdnsMatch: false,
        forwardDns: false,
        hostMismatch: false,
        literalMismatch: false,
      },
      bigco: {
        'msn.com': 'msn.com',
        'hotmail.com': 'hotmail.com',
        'yahoo.com': 'yahoo.com,yahoo.co.jp',
        'yahoo.co.jp': 'yahoo.com,yahoo.co.jp',
        'yahoo.co.uk': 'yahoo.co.uk',
        'excite.com': 'excite.com,excitenetwork.com',
        'mailexcite.com': 'excite.com,excitenetwork.com',
        'aol.com': 'aol.com',
        'compuserve.com': 'compuserve.com,adelphia.net',
        'nortelnetworks.com': 'nortelnetworks.com,nortel.com',
        'earthlink.net': 'earthlink.net',
        'earthling.net': 'earthling.net',
        'google.com': 'google.com',
        'gmail.com': 'google.com,gmail.com',
      },
      check: {
        protoMismatch: true,
        matchRe: true,
        bareIp: true,
        dynamic: true,
        bigCompany: true,
        validHostname: true,
        rdnsMatch: true,
        forwardDns: true,
        hostMismatch: true,
        literalMismatch: 2,
      },
      listRe: /^()$/i,
    })
  })
})

describe('deprecated key migration', () => {
  let plugin

  beforeEach(async () => {
    ;({ plugin } = await setup())
  })

  const inject = (p, cfg) => {
    p.config.get = () => cfg
    p.loadHeloChecksIni()
  }

  it('check.mismatch -> check.host_mismatch (with deprecation log)', () => {
    const logged = []
    plugin.logerror = (msg) => logged.push(msg)
    inject(plugin, {
      check: { mismatch: true },
      reject: {},
      skip: {},
      bigco: {},
    })
    assert.equal(plugin.cfg.check.hostMismatch, true)
    assert.ok(logged.some((m) => /deprecated/.test(m)))
  })

  it('reject.mismatch -> reject.host_mismatch (with deprecation log)', () => {
    const logged = []
    plugin.logerror = (msg) => logged.push(msg)
    inject(plugin, {
      check: {},
      reject: { mismatch: true },
      skip: {},
      bigco: {},
    })
    assert.equal(plugin.cfg.reject.hostMismatch, true)
    assert.ok(logged.some((m) => /deprecated/.test(m)))
  })

  it('check_no_dot -> check.valid_hostname', () => {
    inject(plugin, {
      check: {},
      reject: {},
      skip: {},
      bigco: {},
      checkNoDot: true,
    })
    assert.equal(plugin.cfg.check.validHostname, true)
  })

  it('check_dynamic -> check.dynamic', () => {
    inject(plugin, {
      check: {},
      reject: {},
      skip: {},
      bigco: {},
      checkDynamic: true,
    })
    assert.equal(plugin.cfg.check.dynamic, true)
  })

  it('check_raw_ip -> check.bare_ip', () => {
    inject(plugin, {
      check: {},
      reject: {},
      skip: {},
      bigco: {},
      checkRawIp: true,
    })
    assert.equal(plugin.cfg.check.bareIp, true)
  })

  it('defaults literal_mismatch to 2 when missing', () => {
    inject(plugin, { check: {}, reject: {}, skip: {}, bigco: {} })
    assert.equal(plugin.cfg.check.literalMismatch, 2)
  })

  it('preserves an explicit literal_mismatch=0', () => {
    inject(plugin, {
      check: { literalMismatch: 0 },
      reject: {},
      skip: {},
      bigco: {},
    })
    assert.equal(plugin.cfg.check.literalMismatch, 0)
  })
})

describe('init', () => {
  let plugin, connection

  beforeEach(async () => {
    ;({ plugin, connection } = await setup())
  })

  it('records helo_host on first invocation', async () => {
    const r = await callHook(plugin, 'init', connection, 'a.example.com')
    assertCont(r)
    assert.equal(getResult(connection, plugin).heloHost, 'a.example.com')
  })

  it('does not re-add helo_host when already recorded', async () => {
    connection.results.add(plugin, { heloHost: 'a.example.com' })
    await callHook(plugin, 'init', connection, 'a.example.com')
    assert.equal(getResult(connection, plugin).heloHost, 'a.example.com')
  })

  it('preserves the first helo when a different second helo arrives', async () => {
    await callHook(plugin, 'init', connection, 'first.example.com')
    await callHook(plugin, 'init', connection, 'second.example.com')
    assert.equal(getResult(connection, plugin).heloHost, 'first.example.com')
  })
})
