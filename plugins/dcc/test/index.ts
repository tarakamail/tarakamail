import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/constants'
import { afterEach, beforeEach, describe, it } from 'vitest'
import { makePlugin, makeConnection } from '@tarakamail/test-fixtures'
import assert from 'node:assert'
import net from 'node:net'

const testState = {}
// node.js built-in modules


// npm modules


beforeEach(() => {
  testState.plugin = makePlugin('dcc', { register: false })
})

describe('dcc', () => {
  it('loads', () => {
    assert.ok(testState.plugin)
  })
})

describe('load_dcc_ini', () => {
  beforeEach(() => {
    testState.plugin = makePlugin('dcc', { register: false })
    testState.plugin.load_dcc_ini()
  })

  it('loads dcc.ini from config/dcc.ini', () => {
    assert.ok(testState.plugin.cfg.main)
  })

  it('ships with no connection target configured', () => {
    // a path default would mask host/port (the path branch always wins)
    assert.equal(testState.plugin.cfg.dccifd.path, undefined)
  })
})

describe('set_connect_opts', () => {
  beforeEach(() => {
    testState.plugin = makePlugin('dcc', { register: false })
    testState.plugin.cfg = { dccifd: {} }
  })

  it('resolves a unix socket path', () => {
    testState.plugin.cfg.dccifd = { path: '/var/dcc/dccifd' }
    testState.plugin.set_connect_opts()
    assert.deepEqual(testState.plugin.connect_opts, { path: '/var/dcc/dccifd' })
  })

  it('resolves host/port when no path is set', () => {
    testState.plugin.cfg.dccifd = { host: '127.0.0.1', port: 1025 }
    testState.plugin.set_connect_opts()
    assert.deepEqual(testState.plugin.connect_opts, {
      host: '127.0.0.1',
      port: 1025,
    })
  })
})

describe('get_host', () => {
  ;['Unknown', 'NXDOMAIN', 'DNSERROR', undefined].forEach((e) => {
    it(`returns undefined for ${e}`, () => {
      assert.equal(testState.plugin.get_host(e), undefined)
    })
  })

  it('returns a hostname', () => {
    assert.equal(testState.plugin.get_host('host'), 'host')
  })
})

describe('register', () => {
  it('registers an explicit data_post hook', () => {
    testState.plugin = makePlugin('dcc', { register: false })
    testState.plugin.register()
    assert.ok(testState.plugin.hooks.data_post.includes('dcc_data_post'))
  })
})

describe('parse_dcc', () => {
  beforeEach(() => {
    testState.plugin = makePlugin('dcc', { register: false })
    testState.connection = makeConnection({ withTxn: true })
  })

  it('parses result, disposition, and headers', () => {
    const parsed = testState.plugin.parse_dcc(
      testState.connection,
      'A\nA\n\nX-DCC-Foo: bar\n',
    )
    assert.equal(parsed.result, 'A')
    assert.equal(parsed.disposition, 'A')
    assert.deepEqual(parsed.headers, ['X-DCC-Foo: bar'])
  })

  it('adds DCC headers to the transaction', () => {
    testState.plugin.parse_dcc(testState.connection, 'A\nA\n\nX-DCC-Foo: bar\n')
    assert.match(testState.connection.transaction.header.get('X-DCC-Foo'), /bar/)
  })

  it('returns null for a too-short response', () => {
    assert.equal(testState.plugin.parse_dcc(testState.connection, 'A'), null)
  })

  it('returns null when there is no transaction', () => {
    assert.equal(testState.plugin.parse_dcc(makeConnection(), 'A\nA\n'), null)
  })
})

describe('handle_dcc', () => {
  beforeEach(() => {
    testState.plugin = makePlugin('dcc', { register: false })
    testState.connection = makeConnection({ withTxn: true })
  })

  it('annotates the transaction and returns CONT (no reject)', () => {
    const args = testState.plugin.handle_dcc(
      testState.connection,
      { result: 'R', disposition: 'R', headers: ['X-DCC-X: y'] },
      '',
    )
    assert.deepEqual(args, [])
    const r = testState.connection.transaction.results.get('dcc')
    assert.equal(r.result, 'Reject')
    assert.equal(r.disposition, 'Reject')
    assert.equal(r.training, false)
  })

  it('records training mode', () => {
    testState.plugin.handle_dcc(
      testState.connection,
      { result: 'A', disposition: 'A', headers: [] },
      ' spam',
    )
    assert.equal(testState.connection.transaction.results.get('dcc').training, true)
  })
})

describe('dcc_data_post', () => {
  let server

  const primeTxn = () =>
    new Promise((resolve, reject) => {
      const done = (error) => (error ? reject(error) : resolve())
      testState.plugin = makePlugin('dcc')
      testState.connection = makeConnection({ withTxn: true })
      const txn = testState.connection.transaction
      txn.mail_from = { address: 'm@example.com' }
      txn.rcpt_to = [{ address: 'r@example.com' }]
      txn.message_stream.add_line('Subject: hi\r\n')
      txn.message_stream.add_line('\r\n')
      txn.message_stream.add_line('body\r\n')
      txn.message_stream.add_line_end(done)

    })

  const startDccifd = (reply) =>
    new Promise((resolve) => {
      server = net.createServer((s) => {
        s.on('data', () => {})
        s.on('end', () => s.end(reply))
      })
      server.listen(0, '127.0.0.1', () => resolve(server.address().port))
    })

  const run = () =>
    new Promise((resolve) =>
      testState.plugin.dcc_data_post((...a) => resolve(a), testState.connection),
    )

  afterEach(() => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    const s = server
    server = null
    if (s && s.listening) return s.close(done)
    done()

}))

  it('annotates the transaction from a dccifd response', async () => {
    await primeTxn()
    const port = await startDccifd('A\nA\n\nX-DCC-Test: yes\n')
    testState.plugin.connect_opts = { host: '127.0.0.1', port }
    const args = await run()
    assert.deepEqual(args, [])
    const r = testState.connection.transaction.results.get('dcc')
    assert.equal(r.result, 'Accept')
    assert.equal(r.disposition, 'Accept')
  })

  it('continues (CONT) on connection error', async () => {
    await primeTxn()
    testState.plugin.connect_opts = { host: '127.0.0.1', port: 1 } // refused
    const args = await run()
    assert.deepEqual(args, [])
  })

  it('CONT immediately when there is no transaction', async () => {
    testState.plugin = makePlugin('dcc')
    const connection = makeConnection() // no transaction
    const args = await new Promise((resolve) =>
      testState.plugin.dcc_data_post((...a) => resolve(a), connection),
    )
    assert.deepEqual(args, [])
  })
})
