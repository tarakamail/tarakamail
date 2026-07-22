const moduleDir = fileURLToPath(new URL('.', import.meta.url))
import { fileURLToPath } from 'node:url'

import { describe, it, beforeEach } from 'vitest'

import { makeConnection, makePlugin } from '@tarakamail/test-fixtures'

import assert from 'node:assert'
import path from 'node:path'


function setup() {
  let plugin
  try {
    plugin = makePlugin('../src/index', { register: false })
    // plugin.config = plugin.config.module_config(path.resolve('test'))
  } catch (e) {
    console.error(`unable to load elasticsearch plugin: ${e}`)
    throw new Error('failed to load elasticsearch', { cause: e })
  }

  const connection = makeConnection()
  plugin.config.rootPath = path.resolve(moduleDir, '..', '..', 'config')
  return { plugin, connection }
}

describe('register', () => {
  let plugin
  beforeEach(() => {
    ;({ plugin } = setup())
  })

  it('has a register function', () => {
    assert.ok(plugin)
    assert.equal('function', typeof plugin.register)
  })

  it('can run register function', () => {
    // this tests requires a living ES server
    plugin.register()
    // hasn't thrown an exception, success!
    assert.ok(1)
  })
})

describe('objToArray', () => {
  let plugin
  beforeEach(() => {
    plugin = makePlugin('../src/index', { register: false })
  })

  it('converts an object to an array of key vals', () => {
    assert.deepEqual(
      [{ k: 'foo', v: 'bar' }],
      plugin.objToArray({ foo: 'bar' }),
    )
    assert.deepEqual(
      [
        { k: 'foo', v: 'bar' },
        { k: 'baz', v: 'wuz' },
      ],
      plugin.objToArray({ foo: 'bar', baz: 'wuz' }),
    )
  })
})

describe('getIndexName', () => {
  let plugin
  beforeEach(() => {
    plugin = makePlugin('../src/index', { register: false })
  })

  it('gets index name for cxn or txn', () => {
    plugin.cfg = { index: {} }
    assert.ok(/smtp-connection-/.test(plugin.getIndexName('connection')))
    assert.ok(/smtp-transaction-/.test(plugin.getIndexName('transaction')))

    plugin.cfg.index.connection = 'cxn'
    plugin.cfg.index.transaction = 'txn'
    assert.ok(/cxn-/.test(plugin.getIndexName('connection')))
    assert.ok(/txn-/.test(plugin.getIndexName('transaction')))
  })
})

describe('populate_conn_properties', () => {
  let plugin, connection
  beforeEach(() => {
    ;({ plugin, connection } = setup())
  })

  it('adds conn.local', () => {
    connection.local.ip = '127.0.0.3'
    connection.local.port = '25'
    const result = {}
    const expected = { ip: '127.0.0.3', port: '25' }
    plugin.loadEsIni()
    plugin.populateConnProperties(connection, result)
    delete result.local.host
    assert.deepEqual(expected, result.local)
  })

  it('adds conn.remote', () => {
    connection.remote.ip = '127.0.0.4'
    connection.remote.port = '2525'
    const result = {}
    const expected = { ip: '127.0.0.4', port: '2525' }
    plugin.loadEsIni()
    plugin.populateConnProperties(connection, result)
    delete result.remote.host
    assert.deepEqual(expected, result.remote)
  })

  it('adds conn.helo', () => {
    connection.hello.host = 'testimerson'
    connection.hello.verb = 'EHLO'
    const result = {}
    const expected = { host: 'testimerson', verb: 'EHLO' }
    plugin.loadEsIni()
    plugin.populateConnProperties(connection, result)
    delete result.remote.host
    assert.deepEqual(expected, result.hello)
  })

  it('adds conn.count', () => {
    connection.errors = 1
    connection.tranCount = 2
    connection.msgCount = { accept: 0 }
    connection.rcptCount = { reject: 1 }
    const result = {}
    const expected = {
      errors: 1,
      trans: 2,
      msg: { accept: 0 },
      rcpt: { reject: 1 },
    }
    plugin.loadEsIni()
    plugin.populateConnProperties(connection, result)
    delete result.remote.host
    assert.deepEqual(expected, result.count)
  })
})

describe('get_plugin_results', () => {
  let plugin, connection
  beforeEach(() => {
    ;({ plugin, connection } = setup())
  })

  it('adds plugin results to results object', () => {
    plugin.loadEsIni()
    connection.startTime = Date.now() - 1000
    connection.remote = { ip: '127.0.0.3', host: 'localmail' }
    connection.results.add(plugin, { pass: 'test' })
    connection.results.add({ name: 'queue' }, { pass: 'delivered' })
    const expectedResult = {
      '../src/index': { pass: ['test'] },
      queue: { pass: ['delivered'] },
    }
    delete plugin.cfg.topLevelNames
    const result = plugin.getPluginResults(connection)
    assert.deepEqual(expectedResult, result)
  })
})

describe('trim_plugin_name', () => {
  let plugin
  beforeEach(() => {
    plugin = makePlugin('../src/index', { register: false })
  })

  const testObj = {
    'data.headers': {},
    'connect.geoip': {},
    'connect.asn': {},
    'helo.checks': {},
    'rcptTo.qmailDeliverable': {},
    'mailFrom.isResolvable': {},
  }

  it(`trims connection phase prefix: data`, () => {
    plugin.trimPluginName(testObj, 'data.headers')
    assert.deepEqual(testObj.headers, {})
  })

  it(`trims connection phase prefix: connect`, () => {
    plugin.trimPluginName(testObj, 'connect.geoip')
    assert.deepEqual(testObj.geoip, {})

    plugin.trimPluginName(testObj, 'connect.asn')
    assert.deepEqual(testObj.asn, {})
  })

  it(`trims connection phase prefix: rcpt_to`, () => {
    plugin.trimPluginName(testObj, 'rcptTo.qmailDeliverable')
    assert.deepEqual(testObj.qmailDeliverable, {})
  })

  it(`trims connection phase prefix: mail_from`, () => {
    plugin.trimPluginName(testObj, 'mailFrom.isResolvable')
    assert.deepEqual(testObj.isResolvable, {})
  })

  it(`trims connection phase prefix: helo`, () => {
    plugin.trimPluginName(testObj, 'helo.checks')
    assert.deepEqual(testObj.helo, {})
  })
})
