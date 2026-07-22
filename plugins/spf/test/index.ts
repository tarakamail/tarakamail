import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'
import { describe, it, beforeEach } from 'vitest'
import { Address } from '@tarakamail/core/address'
import { makeConnection, makePlugin } from '@tarakamail/test-fixtures'

import { SPF as SPF } from '../src/spf'
import assert from 'node:assert'

import constants from '@tarakamail/core/constants'
// node.js built-in modules

// npm modules

const spf = new SPF()

let plugin
let connection

beforeEach(() => {
  plugin = makePlugin('spf', { register: false })

  plugin.timeout = 8000
  plugin.loadSpfIni()

  // comment this line to see detailed SPF evaluation
  plugin.SPF.prototype.logDebug = () => {}

  connection = makeConnection({ withTxn: true })
})

describe('spf', () => {
  it('loads', () => {
    assert.ok(plugin)
  })
})

describe('load_spf_ini', () => {
  it('loads spf.ini from config/spf.ini', () => {
    plugin.loadSpfIni()
    assert.ok(plugin.cfg.main)
  })
})

describe('_configure_spf', () => {
  it('copies a validated fcrdns name into spf.p_name', () => {
    const conn = {
      results: {
        get: (name) =>
          name === 'fcrdns' ? { fcrdns: ['mta.sender.example'] } : null,
      },
    }
    const out = plugin._configureSpf(new SPF(), conn)
    assert.equal(out.pName, 'mta.sender.example')
  })

  it('leaves p_name undefined when fcrdns has no validated names', () => {
    const conn = {
      results: { get: () => ({ fcrdns: [] }) },
    }
    const out = plugin._configureSpf(new SPF(), conn)
    assert.equal(out.pName, undefined)
  })

  it('is safe when connection has no results store', () => {
    const out = plugin._configureSpf(new SPF(), undefined)
    assert.equal(out.pName, undefined)
  })
})

describe('return_results', () => {
  it('result, none, reject=false', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.cfg.deny.mfromNone = false
    plugin.returnResults(
      function next() {
        assert.equal(undefined, arguments[0])
        done()
      },
      connection,
      spf,
      'mfrom',
      spf.spfNone,
      'test@example.com',
    )

}))

  it('result, none, reject=true', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.cfg.deny.mfromNone = true
    plugin.returnResults(
      function next() {
        assert.equal(DENY, arguments[0])
        done()
      },
      connection,
      spf,
      'mfrom',
      spf.spfNone,
      'test@example.com',
    )

}))

  it('result, neutral', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.returnResults(
      function next() {
        assert.equal(undefined, arguments[0])
        done()
      },
      connection,
      spf,
      'mfrom',
      spf.spfNeutral,
      'test@example.com',
    )

}))

  it('result, pass', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.returnResults(
      function next() {
        assert.equal(undefined, arguments[0])
        done()
      },
      connection,
      spf,
      'mfrom',
      spf.spfPass,
      'test@example.com',
    )

}))

  it('result, softfail, reject=false', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.cfg.deny.mfromSoftfail = false
    plugin.returnResults(
      function next() {
        assert.equal(undefined, arguments[0])
        done()
      },
      connection,
      spf,
      'mfrom',
      spf.spfSoftfail,
      'test@example.com',
    )

}))

  it('result, softfail, reject=true', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.cfg.deny.mfromSoftfail = true
    plugin.returnResults(
      function next() {
        assert.equal(DENY, arguments[0])
        done()
      },
      connection,
      spf,
      'mfrom',
      spf.spfSoftfail,
      'test@example.com',
    )

}))

  it('result, fail, reject=false', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.cfg.deny.mfromFail = false
    plugin.returnResults(
      function next() {
        assert.equal(undefined, arguments[0])
        done()
      },
      connection,
      spf,
      'mfrom',
      spf.spfFail,
      'test@example.com',
    )

}))

  it('result, fail, reject=true', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.cfg.deny.mfromFail = true
    plugin.returnResults(
      function next() {
        assert.equal(DENY, arguments[0])
        done()
      },
      connection,
      spf,
      'mfrom',
      spf.spfFail,
      'test@example.com',
    )

}))

  it('result, temperror, reject=false', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.cfg.defer.mfromTemperror = false
    plugin.returnResults(
      function next() {
        assert.equal(undefined, arguments[0])
        done()
      },
      connection,
      spf,
      'mfrom',
      spf.spfTemperror,
      'test@example.com',
    )

}))

  it('result, temperror, reject=true', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.cfg.defer.mfromTemperror = true
    plugin.returnResults(
      function next() {
        assert.equal(DENYSOFT, arguments[0])
        done()
      },
      connection,
      spf,
      'mfrom',
      spf.spfTemperror,
      'test@example.com',
    )

}))

  it('result, permerror, reject=false', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.cfg.deny.mfromPermerror = false
    plugin.returnResults(
      function next() {
        assert.equal(undefined, arguments[0])
        done()
      },
      connection,
      spf,
      'mfrom',
      spf.spfPermerror,
      'test@example.com',
    )

}))

  it('result, permerror, reject=true', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.cfg.deny.mfromPermerror = true
    plugin.returnResults(
      function next() {
        assert.equal(DENY, arguments[0])
        done()
      },
      connection,
      spf,
      'mfrom',
      spf.spfPermerror,
      'test@example.com',
    )

}))

  it('result, unknown', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.returnResults(
      function next() {
        assert.equal(undefined, arguments[0])
        done()
      },
      connection,
      spf,
      'mfrom',
      'unknown',
      'test@example.com',
    )

}))
})

describe('hook_helo', () => {
  it('rfc1918', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    let completed = 0
    function next(rc) {
      completed++
      assert.equal(undefined, rc)
      if (completed >= 2) done()
    }
    connection.remote.isPrivate = true
    plugin.heloSpf(next, connection)
    plugin.heloSpf(next, connection, 'helo.sender.com')

}))

  it('IPv4 literal', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    connection.remote.ip = '190.168.1.1'
    plugin.heloSpf(
      function next(rc) {
        assert.equal(undefined, rc)
        done()
      },
      connection,
      '[190.168.1.1]',
    )

}))

  it('MX with no A record', { timeout: 5000 }, () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    connection.set('remote.ip', '192.0.2.0')
    plugin.heloSpf(
      function next(rc) {
        assert.equal(undefined, rc)
        done()
      },
      connection,
      'test.haraka.tnpi.net',
    )

}))
})

const testAddr = new Address('<test@example.com>')

describe('hook_mail', { timeout: 5000 }, () => {
  it('rfc1918', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    connection.set('remote.is_private', true)
    connection.set('remote.ip', '192.168.1.1')
    plugin.hookMail(
      function next() {
        assert.equal(undefined, arguments[0])
        done()
      },
      connection,
      [testAddr],
    )

}))

  it('rfc1918 relaying', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    connection.set('remote.is_private', true)
    connection.set('remote.ip', '192.168.1.1')
    connection.relaying = true
    plugin.hookMail(
      function next() {
        assert.ok([undefined, constants.CONT].includes(arguments[0]))
        done()
      },
      connection,
      [testAddr],
    )

}))

  it('no txn', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    connection.remote.ip = '207.85.1.1'
    delete connection.transaction
    plugin.hookMail(function next() {
      assert.equal(undefined, arguments[0])
      assert.equal(undefined, arguments[1])
      done()
    }, connection)

}))

  it('txn, no helo', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.cfg.deny.mfromFail = false
    connection.set('remote.ip', '207.85.1.1')
    plugin.hookMail(
      function next() {
        assert.equal(undefined, arguments[0])
        assert.equal(undefined, arguments[1])
        done()
      },
      connection,
      [testAddr],
    )

}))

  it('txn', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    connection.set('remote.ip', '207.85.1.1')
    connection.set('hello.host', 'mail.example.com')
    plugin.hookMail(
      function next(rc) {
        assert.equal(undefined, rc)
        done()
      },
      connection,
      [testAddr],
    )

}))

  it('txn, relaying', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    connection.set('remote.ip', '207.85.1.1')
    connection.set('relaying', true)
    connection.set('hello.host', 'mail.example.com')
    plugin.hookMail(
      function next(rc) {
        assert.equal(undefined, rc)
        done()
      },
      connection,
      [testAddr],
    )

}))

  it('txn, relaying, is_private', { timeout: 12000 }, () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.cfg.relay.context = 'myself'
    plugin.cfg.denyRelay.mfromFail = true
    connection.set('remote.ip', '127.0.1.1')
    connection.set('remote.is_private', true)
    connection.relaying = true
    connection.set('hello.host', 'www.tnpi.net')
    plugin.nu.publicIp = '66.128.51.165'
    plugin.hookMail(
      function next(rc) {
        assert.equal(undefined, rc)
        done()
      },
      connection,
      [new Address('<nonexist@tnpi.net>')],
    )

}))
})
