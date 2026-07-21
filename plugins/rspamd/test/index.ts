import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/constants'
import { PassThrough } from 'node:stream'
import { afterEach, beforeEach, describe, it } from 'vitest'

import { Address } from '@tarakamail/email-address'
import { makeConnection, makePlugin } from '@tarakamail/test-fixtures'

import assert from 'node:assert'
import fs from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import os from 'node:os'
import path from 'node:path'

const testState = {}






const _set_up = () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
  testState.plugin = makePlugin('rspamd')
  testState.plugin.cfg = structuredClone(testState.plugin.cfg)
  testState.connection = makeConnection({ withTxn: true })
  done()

})

describe('register', () => {
  beforeEach(_set_up)

  it('loads the rspamd plugin', () => {
    assert.equal('rspamd', testState.plugin.name)
  })

  it('register loads rspamd.ini', () => {
    testState.plugin.register()
    assert.ok(testState.plugin.cfg)
    assert.equal(true, testState.plugin.cfg.reject.spam)
    assert.ok(testState.plugin.cfg.header.bar)
  })
})

describe('add_headers', () => {
  beforeEach(_set_up)

  it('add_headers exists as function', () => {
    assert.equal('function', typeof testState.plugin.add_headers)
  })

  it('adds a header to a message with positive score', () => {
    const test_data = {
      score: 1.1,
      symbols: {
        FOO: {
          name: 'FOO',
          score: 0.1,
          description: 'foo',
          options: ['foo', 'bar'],
        },
        BAR: {
          name: 'BAR',
          score: 1.0,
          description: 'bar',
        },
      },
    }
    testState.plugin.cfg.main.add_headers = 'always'
    testState.plugin.add_headers(testState.connection, test_data)
    assert.deepEqual(
      testState.connection.transaction.header.headers['x-rspamd-score'],
      ['1.1'],
    )
    assert.deepEqual(
      testState.connection.transaction.header.headers['x-rspamd-bar'],
      ['+'],
    )
    assert.deepEqual(
      testState.connection.transaction.header.headers['x-rspamd-report'],
      ['FOO(0.1) BAR(1)'],
    )
  })

  it('adds a header to a message with negative score', () => {
    const test_data = { score: -1 }
    testState.plugin.cfg.main.add_headers = 'always'
    testState.plugin.add_headers(testState.connection, test_data)
    assert.deepEqual(
      testState.connection.transaction.header.headers['x-rspamd-score'],
      ['-1'],
    )
    assert.deepEqual(
      testState.connection.transaction.header.headers['x-rspamd-bar'],
      ['-'],
    )
  })
})

describe('wants_headers_added', () => {
  beforeEach(_set_up)

  it('wants no headers when add_headers=never', () => {
    testState.plugin.cfg.main.add_headers = 'never'
    assert.equal(
      testState.plugin.wants_headers_added({ action: 'add header' }),
      false,
    )
  })

  it('always wants no headers when add_headers=always', () => {
    testState.plugin.cfg.main.add_headers = 'always'
    assert.equal(testState.plugin.wants_headers_added({ action: 'beat it' }), true)
  })

  it('wants headers when rspamd response indicates, add_headers=sometimes', () => {
    testState.plugin.cfg.main.add_headers = 'sometimes'
    assert.equal(
      testState.plugin.wants_headers_added({ action: 'add header' }),
      true,
    )
    assert.equal(
      testState.plugin.wants_headers_added({ action: 'brownlist' }),
      false,
    )
  })
})

describe('parse_response', () => {
  beforeEach(_set_up)

  it('returns undef on empty string', () => {
    assert.equal(testState.plugin.parse_response('', testState.connection), undefined)
  })

  it('returns undef on empty object', () => {
    assert.equal(testState.plugin.parse_response('{}', testState.connection), undefined)
  })
})

describe('should_check', () => {
  beforeEach(() => {
    testState.plugin = makePlugin('rspamd', { register: false })
    testState.plugin.register()
    testState.plugin.cfg = structuredClone(testState.plugin.cfg)
    testState.connection = makeConnection()
    testState.connection.init_transaction()

    // init defaults
    testState.plugin.cfg.check.local_ip = false
    testState.plugin.cfg.check.private_ip = false
    testState.plugin.cfg.check.authenticated = false

    testState.connection.remote.is_local = false
    testState.connection.remote.is_private = false
    testState.connection.notes.auth_user = undefined
  })

  it('checks authenticated', () => {
    testState.connection.notes.auth_user = 'username'
    testState.plugin.cfg.check.authenticated = true
    assert.equal(testState.plugin.should_check(testState.connection), true)
  })

  it('skips authenticated', () => {
    testState.connection.notes.auth_user = 'username'
    testState.plugin.cfg.check.authenticated = false
    assert.equal(testState.plugin.should_check(testState.connection), false)
  })

  it('skips relaying', () => {
    testState.connection.relaying = true
    testState.plugin.cfg.check.relay = false
    assert.equal(testState.plugin.should_check(testState.connection), false)
  })

  it('checks not relaying', () => {
    testState.connection.relaying = false
    testState.plugin.cfg.check.relay = false
    assert.equal(testState.plugin.should_check(testState.connection), true)
  })

  it('checks relaying when enabled', () => {
    testState.connection.relaying = true
    testState.plugin.cfg.check.relay = true
    assert.equal(testState.plugin.should_check(testState.connection), true)
  })

  it('checks local IP', () => {
    testState.connection.remote.is_local = true
    testState.plugin.cfg.check.local_ip = true
    assert.equal(testState.plugin.should_check(testState.connection), true)
  })

  it('skips local IP', () => {
    testState.connection.remote.is_local = true
    testState.plugin.cfg.check.local_ip = false
    assert.equal(testState.plugin.should_check(testState.connection), false)
  })

  it('checks private IP', () => {
    testState.connection.remote.is_private = true
    testState.plugin.cfg.check.private_ip = true
    assert.equal(testState.plugin.should_check(testState.connection), true)
  })

  it('skips private IP', () => {
    testState.connection.remote.is_private = true
    testState.plugin.cfg.check.private_ip = false
    assert.equal(testState.plugin.should_check(testState.connection), false)
  })

  it('checks public ip', () => {
    assert.equal(testState.plugin.should_check(testState.connection), true)
  })

  it('skip localhost if check.local_ip = false and check.private_ip = true', () => {
    testState.connection.remote.is_local = true
    testState.connection.remote.is_private = true
    testState.plugin.cfg.check.local_ip = false
    testState.plugin.cfg.check.private_ip = true
    assert.equal(testState.plugin.should_check(testState.connection), false)
  })

  it('checks localhost if check.local_ip = true and check.private_ip = false', () => {
    testState.connection.remote.is_local = true
    testState.connection.remote.is_private = true
    testState.plugin.cfg.check.local_ip = true
    testState.plugin.cfg.check.private_ip = false
    assert.equal(testState.plugin.should_check(testState.connection), true)
  })
})

describe.skip('data_post', () => {
  beforeEach(_set_up)

  it('streams a message to rspamd and gets response', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    testState.plugin.cfg.main.host = 'mail.example.com'
    testState.plugin.cfg.main.timeout = 29000
    testState.plugin.cfg.check.local_ip = true
    testState.plugin.cfg.check.private_ip = true
    testState.plugin.cfg.check.relay = true

    testState.connection.remote.ip = '209.85.208.48'
    testState.connection.hello.host = 'mail-ed1-f48.google.com'

    const specimen = fs.readFileSync('./test/fixtures/spam.eml', 'utf8')

    for (const line of specimen.split(/\r?\n/g)) {
      testState.connection.transaction.add_data(`${line}\r\n`)
    }

    testState.connection.transaction.end_data()
    testState.connection.transaction.ensure_body()

    testState.plugin.rspamd_data_post(() => {
      done()
    }, testState.connection)

}))
})

// Regression for haraka/message-stream#22.
describe('rspamd request cleanup', () => {
  let server

  beforeEach(() => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    testState.plugin = makePlugin('rspamd')
    testState.plugin.cfg = structuredClone(testState.plugin.cfg)
    testState.connection = makeConnection({
      mailFrom: 'm@example.com',
      rcptTo: ['r@example.com'],
    })
    const txn = testState.connection.transaction
    txn.uuid = 'TEST-UUID'
    txn.message_stream.add_line('Header: 1\r\n')
    txn.message_stream.add_line('\r\n')
    txn.message_stream.add_line('Body\r\n')
    txn.message_stream.add_line_end(done)

}))

  afterEach(() => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    if (server) server.close(done)
    else done()

}))

  it('unpipes message_stream when rspamd drops the request', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    // Fake rspamd that accepts then immediately destroys the socket.
    server = http.createServer(() => {})
    server.on('connection', (s) => setImmediate(() => s.destroy()))
    server.listen(0, '127.0.0.1', () => {
      testState.plugin.cfg.main.host = '127.0.0.1'
      testState.plugin.cfg.main.port = server.address().port

      testState.plugin.rspamd_data_post(() => {
        const dest = new PassThrough()
        dest.resume()
        assert.doesNotThrow(
          () => testState.connection.transaction.message_stream.pipe(dest),
          'message_stream must be free for re-pipe afterAll req error',
        )
        done()
      }, testState.connection)
    })

}))

  it('unpipes message_stream on timeout', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    // Server that accepts then hangs — forces the plugin timeout path.
    server = http.createServer(() => {
      /* never respond */
    })
    server.listen(0, '127.0.0.1', () => {
      testState.plugin.cfg.main.host = '127.0.0.1'
      testState.plugin.cfg.main.port = server.address().port
      testState.plugin.cfg.main.timeout = 1 // 1s

      testState.plugin.rspamd_data_post(() => {
        const dest = new PassThrough()
        dest.resume()
        assert.doesNotThrow(
          () => testState.connection.transaction.message_stream.pipe(dest),
          'message_stream must be free for re-pipe afterAll timeout',
        )
        done()
      }, testState.connection)
    })

}))
})

// ─── Characterization tests ──────────────────────────────────────────────────
// These lock in current behavior of the uncovered exports prior to refactor.
// If any assertion changes, the refactor changed observable behavior — that
// should be intentional and reflected in the CHANGELOG.

describe('get_options', () => {
  beforeEach(_set_up)

  it('uses unix_socket when configured', () => {
    testState.plugin.cfg.main.unix_socket = '/var/run/rspamd.sock'
    const opts = testState.plugin.get_options(testState.connection)
    assert.equal(opts.socketPath, '/var/run/rspamd.sock')
    assert.equal(opts.port, undefined)
    assert.equal(opts.host, undefined)
  })

  it('uses host/port when no unix_socket', () => {
    testState.plugin.cfg.main.host = 'rspamd.example.com'
    testState.plugin.cfg.main.port = 11334
    const opts = testState.plugin.get_options(testState.connection)
    assert.equal(opts.host, 'rspamd.example.com')
    assert.equal(opts.port, 11334)
    assert.equal(opts.socketPath, undefined)
  })

  it('sets request method and path', () => {
    const opts = testState.plugin.get_options(testState.connection)
    assert.equal(opts.method, 'POST')
    assert.equal(opts.path, '/checkv2')
  })

  it('supports custom request path', () => {
    testState.plugin.cfg.main.path = '/checkv3'
    const opts = testState.plugin.get_options(testState.connection)
    assert.equal(opts.path, '/checkv3')
  })

  it('sets User header from auth_user', () => {
    testState.connection.notes.auth_user = 'bob@example.com'
    const opts = testState.plugin.get_options(testState.connection)
    assert.equal(opts.headers.User, 'bob@example.com')
  })

  it('sets IP header from remote.ip', () => {
    testState.connection.remote.ip = '203.0.113.5'
    const opts = testState.plugin.get_options(testState.connection)
    assert.equal(opts.headers.IP, '203.0.113.5')
  })

  it('prefers fcrdns Hostname over remote.host', () => {
    testState.connection.remote.host = 'fallback.example.com'
    testState.connection.results.add(
      { name: 'fcrdns' },
      { fcrdns: ['real.example.com'] },
    )
    const opts = testState.plugin.get_options(testState.connection)
    assert.equal(opts.headers.Hostname, 'real.example.com')
  })

  it('falls back to remote.host when no fcrdns result', () => {
    testState.connection.remote.host = 'fallback.example.com'
    const opts = testState.plugin.get_options(testState.connection)
    assert.equal(opts.headers.Hostname, 'fallback.example.com')
  })

  it('sets Helo from hello.host', () => {
    testState.connection.hello.host = 'helo.example.com'
    const opts = testState.plugin.get_options(testState.connection)
    assert.equal(opts.headers.Helo, 'helo.example.com')
  })

  it('SPF from transaction results wins over connection results', () => {
    testState.connection.results.add({ name: 'spf' }, { result: 'NEUTRAL' })
    testState.connection.transaction.results.add({ name: 'spf' }, { result: 'PASS' })
    const opts = testState.plugin.get_options(testState.connection)
    assert.deepEqual(opts.headers.SPF, { result: 'pass' })
  })

  it('falls back to connection SPF when transaction has none', () => {
    testState.connection.results.add({ name: 'spf' }, { result: 'FAIL' })
    const opts = testState.plugin.get_options(testState.connection)
    assert.deepEqual(opts.headers.SPF, { result: 'fail' })
  })

  it('sets From from mail_from', () => {
    testState.connection.transaction.mail_from = new Address('<sender@example.com>')
    const opts = testState.plugin.get_options(testState.connection)
    assert.equal(opts.headers.From, 'sender@example.com')
  })

  it('single rcpt gets Rcpt and Deliver-To', () => {
    testState.connection.transaction.rcpt_to = [new Address('<one@example.com>')]
    const opts = testState.plugin.get_options(testState.connection)
    assert.deepEqual(opts.headers.Rcpt, ['one@example.com'])
    assert.equal(opts.headers['Deliver-To'], 'one@example.com')
  })

  it('multi rcpt gets Rcpt array only (no Deliver-To)', () => {
    testState.connection.transaction.rcpt_to = [
      new Address('<one@example.com>'),
      new Address('<two@example.com>'),
    ]
    const opts = testState.plugin.get_options(testState.connection)
    assert.deepEqual(opts.headers.Rcpt, ['one@example.com', 'two@example.com'])
    assert.equal(opts.headers['Deliver-To'], undefined)
  })

  it('sets Queue-Id from transaction uuid', () => {
    testState.connection.transaction.uuid = 'ABC-123'
    const opts = testState.plugin.get_options(testState.connection)
    assert.equal(opts.headers['Queue-Id'], 'ABC-123')
  })

  it('sets TLS headers when tls.enabled', () => {
    testState.connection.tls.enabled = true
    testState.connection.tls.cipher = {
      name: 'TLS_AES_256_GCM_SHA384',
      version: 'TLSv1.3',
    }
    const opts = testState.plugin.get_options(testState.connection)
    assert.equal(opts.headers['TLS-Cipher'], 'TLS_AES_256_GCM_SHA384')
    assert.equal(opts.headers['TLS-Version'], 'TLSv1.3')
  })

  it('sets https transport options when scheme=https', () => {
    testState.plugin.cfg.main.scheme = 'https'
    testState.plugin.cfg.main.host = 'rspamd.example.com'
    testState.plugin.cfg.main.port = 443
    testState.plugin.cfg.tls.servername = 'scan.example.com'
    testState.plugin.cfg.tls.reject_unauthorized = false
    const opts = testState.plugin.get_options(testState.connection)
    assert.equal(opts.protocol, 'https:')
    assert.equal(opts.host, 'rspamd.example.com')
    assert.equal(opts.port, 443)
    assert.equal(opts.servername, 'scan.example.com')
    assert.equal(opts.rejectUnauthorized, false)
  })

  it('loads https cert options from files', () => {
    testState.plugin.cfg.main.scheme = 'https'
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rspamd-test-'))
    const caFile = path.join(dir, 'ca.pem')
    const certFile = path.join(dir, 'cert.pem')
    const keyFile = path.join(dir, 'key.pem')
    try {
      fs.writeFileSync(caFile, 'ca')
      fs.writeFileSync(certFile, 'cert')
      fs.writeFileSync(keyFile, 'key')
      testState.plugin.cfg.tls.ca_file = caFile
      testState.plugin.cfg.tls.cert_file = certFile
      testState.plugin.cfg.tls.key_file = keyFile

      const opts = testState.plugin.get_options(testState.connection)
      assert.equal(opts.ca.toString(), 'ca')
      assert.equal(opts.cert.toString(), 'cert')
      assert.equal(opts.key.toString(), 'key')
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('sets rspamd settings controls', () => {
    testState.plugin.cfg.request.settings_id = 'uribl'
    testState.plugin.cfg.request.settings = '{"groups_enabled":["surbl"]}'
    testState.plugin.cfg.request.flags = 'groups,milter'
    testState.plugin.cfg.request.ext_urls = true
    testState.plugin.cfg.request.pass_all = true

    const opts = testState.plugin.get_options(testState.connection)
    assert.equal(opts.headers['Settings-ID'], 'uribl')
    assert.equal(opts.headers.Settings, '{"groups_enabled":["surbl"]}')
    assert.equal(opts.headers.Pass, 'all')
    assert.equal(opts.headers.Flags, 'groups,milter,ext_urls')
  })

  it('sets basic auth header', () => {
    testState.plugin.cfg.auth = {
      basic_user: 'u',
      basic_pass: 'p',
    }
    const opts = testState.plugin.get_options(testState.connection)
    assert.equal(opts.headers.Authorization, 'Basic dTpw')
  })

  it('sets header auth from env var', () => {
    process.env.RSPAMD_AUTH = 'Bearer abc123'
    try {
      testState.plugin.cfg.auth = {
        header: 'Authorization',
        value_env: 'RSPAMD_AUTH',
      }
      const opts = testState.plugin.get_options(testState.connection)
      assert.equal(opts.headers.Authorization, 'Bearer abc123')
    } finally {
      delete process.env.RSPAMD_AUTH
    }
  })

  it('sets request_headers from config', () => {
    testState.plugin.cfg.request_headers = {
      'MTA-Tag': 'outbound',
      'X-API-Key': 'sekret',
    }
    const opts = testState.plugin.get_options(testState.connection)
    assert.equal(opts.headers['MTA-Tag'], 'outbound')
    assert.equal(opts.headers['X-API-Key'], 'sekret')
  })
})

describe('get_request_client', () => {
  beforeEach(_set_up)

  it('returns http client for http options', () => {
    assert.equal(testState.plugin.get_request_client({ protocol: 'http:' }), http)
  })

  it('returns https client for https options', () => {
    assert.equal(testState.plugin.get_request_client({ protocol: 'https:' }), https)
  })

  it('returns http client for socketPath', () => {
    assert.equal(
      testState.plugin.get_request_client({ socketPath: '/tmp/rspamd.sock' }),
      http,
    )
  })
})

describe('get_smtp_message', () => {
  beforeEach(_set_up)

  it('returns undefined when smtp_message disabled', () => {
    testState.plugin.cfg.smtp_message.enabled = false
    assert.equal(
      testState.plugin.get_smtp_message({
        data: { messages: { smtp_message: 'x' } },
      }),
      undefined,
    )
  })

  it('returns undefined when data.messages missing', () => {
    assert.equal(testState.plugin.get_smtp_message({ data: {} }), undefined)
  })

  it('returns undefined when messages is not an object', () => {
    assert.equal(
      testState.plugin.get_smtp_message({ data: { messages: 'string' } }),
      undefined,
    )
  })

  it('returns smtp_message when present', () => {
    assert.equal(
      testState.plugin.get_smtp_message({
        data: { messages: { smtp_message: 'rejected by policy' } },
      }),
      'rejected by policy',
    )
  })
})

describe('do_rewrite', () => {
  beforeEach(_set_up)

  it('returns false when rewrite_subject disabled', () => {
    testState.plugin.cfg.rewrite_subject.enabled = false
    assert.equal(
      testState.plugin.do_rewrite(testState.connection, { action: 'rewrite subject' }),
      false,
    )
  })

  it('returns false when action is not rewrite subject', () => {
    assert.equal(
      testState.plugin.do_rewrite(testState.connection, { action: 'add header' }),
      false,
    )
  })

  it('substitutes %s with old Subject', () => {
    testState.connection.transaction.header.add('Subject', 'Hello there')
    testState.plugin.do_rewrite(testState.connection, {
      action: 'rewrite subject',
      subject: 'TAG: %s',
    })
    assert.equal(
      testState.connection.transaction.header.get('Subject'),
      'TAG: Hello there',
    )
  })

  it('uses cfg.subject when data.subject absent', () => {
    testState.connection.transaction.header.add('Subject', 'Hi')
    testState.plugin.cfg.subject = '[X] %s'
    testState.plugin.do_rewrite(testState.connection, { action: 'rewrite subject' })
    assert.equal(testState.connection.transaction.header.get('Subject'), '[X] Hi')
  })

  it('substitutes with empty string when no old Subject', () => {
    testState.plugin.do_rewrite(testState.connection, {
      action: 'rewrite subject',
      subject: 'TAG: %s',
    })
    assert.equal(testState.connection.transaction.header.get('Subject'), 'TAG: ')
  })
})

describe('add_dkim_header', () => {
  beforeEach(_set_up)

  it('no-op when dkim disabled', () => {
    testState.plugin.cfg.dkim.enabled = false
    testState.plugin.add_dkim_header(testState.connection, {
      'dkim-signature': 'v=1; a=rsa-sha256;...',
    })
    assert.equal(testState.connection.transaction.header.get('DKIM-Signature'), '')
  })

  it('no-op when no signature in data', () => {
    testState.plugin.cfg.dkim.enabled = true
    testState.plugin.add_dkim_header(testState.connection, {})
    assert.equal(testState.connection.transaction.header.get('DKIM-Signature'), '')
  })

  it('adds header when enabled and signature present', () => {
    testState.plugin.cfg.dkim.enabled = true
    testState.plugin.add_dkim_header(testState.connection, {
      'dkim-signature': 'v=1; a=rsa-sha256; d=example.com',
    })
    assert.equal(
      testState.connection.transaction.header.get('DKIM-Signature'),
      'v=1; a=rsa-sha256; d=example.com',
    )
  })
})

describe('do_milter_headers', () => {
  beforeEach(_set_up)

  it('no-op when rmilter_headers disabled', () => {
    testState.plugin.cfg.rmilter_headers.enabled = false
    testState.plugin.do_milter_headers(testState.connection, {
      milter: { add_headers: { 'X-Foo': 'bar' } },
    })
    assert.equal(testState.connection.transaction.header.get('X-Foo'), '')
  })

  it('no-op when data.milter absent', () => {
    testState.plugin.do_milter_headers(testState.connection, {})
    // nothing to assert beyond no throw
    assert.ok(true)
  })

  it('removes headers listed in remove_headers', () => {
    testState.connection.transaction.header.add('X-Drop', 'kill me')
    testState.plugin.do_milter_headers(testState.connection, {
      milter: { remove_headers: { 'X-Drop': 1 } },
    })
    assert.equal(testState.connection.transaction.header.get('X-Drop'), '')
  })

  it('adds string header value', () => {
    testState.plugin.do_milter_headers(testState.connection, {
      milter: { add_headers: { 'X-Str': 'plain' } },
    })
    assert.equal(testState.connection.transaction.header.get('X-Str'), 'plain')
  })

  it('adds {value: ...} object value', () => {
    testState.plugin.do_milter_headers(testState.connection, {
      milter: { add_headers: { 'X-Obj': { value: 'wrapped' } } },
    })
    assert.equal(testState.connection.transaction.header.get('X-Obj'), 'wrapped')
  })

  it('adds each entry in an array of strings', () => {
    testState.plugin.do_milter_headers(testState.connection, {
      milter: { add_headers: { 'X-Arr': ['a', 'b'] } },
    })
    assert.deepEqual(testState.connection.transaction.header.get_all('X-Arr'), [
      'a',
      'b',
    ])
  })

  it('adds each entry in an array of objects', () => {
    testState.plugin.do_milter_headers(testState.connection, {
      milter: {
        add_headers: { 'X-Arr': [{ value: 'a' }, { value: 'b' }] },
      },
    })
    assert.deepEqual(testState.connection.transaction.header.get_all('X-Arr'), [
      'a',
      'b',
    ])
  })

  it('adds mixed array of strings and objects', () => {
    testState.plugin.do_milter_headers(testState.connection, {
      milter: { add_headers: { 'X-Arr': ['s', { value: 'o' }] } },
    })
    assert.deepEqual(testState.connection.transaction.header.get_all('X-Arr'), [
      's',
      'o',
    ])
  })

  it('does not throw on circular-ref add_headers payload', () => {
    const add_headers = { 'X-OK': 'kept' }
    add_headers.self = add_headers // cycle in JSON.stringify
    assert.doesNotThrow(() => {
      testState.plugin.do_milter_headers(testState.connection, {
        milter: { add_headers },
      })
    })
  })
})

describe('wants_reject', () => {
  beforeEach(_set_up)

  it('returns false when action is not reject', () => {
    assert.equal(
      testState.plugin.wants_reject(testState.connection, { action: 'add header' }),
      false,
    )
  })

  it('authed + reject.authenticated=false → false', () => {
    testState.connection.notes.auth_user = 'u'
    testState.plugin.cfg.reject.authenticated = false
    assert.equal(
      testState.plugin.wants_reject(testState.connection, { action: 'reject' }),
      false,
    )
  })

  it('authed + reject.authenticated=true → true', () => {
    testState.connection.notes.auth_user = 'u'
    testState.plugin.cfg.reject.authenticated = true
    assert.equal(
      testState.plugin.wants_reject(testState.connection, { action: 'reject' }),
      true,
    )
  })

  it('anon + reject.spam=false → false', () => {
    testState.plugin.cfg.reject.spam = false
    assert.equal(
      testState.plugin.wants_reject(testState.connection, { action: 'reject' }),
      false,
    )
  })

  it('anon + reject.spam=true → true', () => {
    testState.plugin.cfg.reject.spam = true
    assert.equal(
      testState.plugin.wants_reject(testState.connection, { action: 'reject' }),
      true,
    )
  })
})

describe('get_clean', () => {
  beforeEach(_set_up)

  it('maps symbols name+score to clean.symbols dict', () => {
    const clean = testState.plugin.get_clean(
      { symbols: { FOO: { name: 'FOO', score: 1.5 } } },
      testState.connection,
    )
    assert.deepEqual(clean.symbols, { FOO: 1.5 })
  })

  it('copies scalar action/is_skipped/required_score/score keys', () => {
    const clean = testState.plugin.get_clean(
      {
        action: 'no action',
        is_skipped: false,
        required_score: 5,
        score: 1.1,
      },
      testState.connection,
    )
    assert.equal(clean.action, 'no action')
    assert.equal(clean.is_skipped, false)
    assert.equal(clean.required_score, 5)
    assert.equal(clean.score, 1.1)
  })

  it('collapses urls array to comma-separated string', () => {
    const clean = testState.plugin.get_clean(
      { urls: ['http://a/', 'http://b/'] },
      testState.connection,
    )
    assert.equal(clean.urls, 'http://a/,http://b/')
  })

  it('collapses emails array to comma-separated string', () => {
    const clean = testState.plugin.get_clean(
      { emails: ['a@x', 'b@x'] },
      testState.connection,
    )
    assert.equal(clean.emails, 'a@x,b@x')
  })

  it('collapses messages dict to "k : v" CSV', () => {
    // Fix for the dead-code bug where the join() result was discarded.
    const clean = testState.plugin.get_clean(
      { messages: { smtp_message: 'rejected', other: 'note' } },
      testState.connection,
    )
    assert.equal(clean.messages, 'smtp_message : rejected,other : note')
  })
})

describe('rspamd_data_post success paths', () => {
  let server

  beforeEach(() => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    testState.plugin = makePlugin('rspamd')
    testState.plugin.cfg = structuredClone(testState.plugin.cfg)
    testState.connection = makeConnection({
      mailFrom: 'm@example.com',
      rcptTo: ['r@example.com'],
    })
    const txn = testState.connection.transaction
    txn.uuid = 'TEST-UUID'
    txn.message_stream.add_line('Header: 1\r\n')
    txn.message_stream.add_line('\r\n')
    txn.message_stream.add_line('Body\r\n')
    txn.message_stream.add_line_end(done)

}))

  afterEach(() => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    if (server) server.close(done)
    else done()

}))

  const startStub = (jsonOrRaw, cb) => {
    server = http.createServer((req, res) => {
      req.resume() // drain the request body
      req.on('end', () => {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(
          typeof jsonOrRaw === 'string' ? jsonOrRaw : JSON.stringify(jsonOrRaw),
        )
      })
    })
    server.listen(0, '127.0.0.1', () => {
      testState.plugin.cfg.main.host = '127.0.0.1'
      testState.plugin.cfg.main.port = server.address().port
      cb()
    })
  }

  it('action=soft reject → DENYSOFT', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    startStub({ action: 'soft reject', score: 5, required_score: 10 }, () => {
      testState.plugin.rspamd_data_post((code) => {
        assert.equal(code, DENYSOFT)
        done()
      }, testState.connection)
    })

}))

  it('action=reject → DENY (anon, reject.spam=true)', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    startStub({ action: 'reject', score: 99, required_score: 10 }, () => {
      testState.plugin.rspamd_data_post((code) => {
        assert.equal(code, DENY)
        done()
      }, testState.connection)
    })

}))

  it('action=add header → CONT with headers added', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    startStub(
      { action: 'add header', score: 5, required_score: 10, symbols: {} },
      () => {
        testState.plugin.cfg.main.add_headers = 'sometimes'
        testState.plugin.rspamd_data_post((code) => {
          assert.equal(code, undefined)
          assert.deepEqual(
            testState.connection.transaction.header.headers['x-rspamd-score'],
            ['5'],
          )
          done()
        }, testState.connection)
      },
    )

}))

  it('empty {} response → CONT', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    startStub({}, () => {
      testState.plugin.rspamd_data_post((code) => {
        assert.equal(code, undefined)
        done()
      }, testState.connection)
    })

}))

  it('bad JSON + defer.error=true → DENYSOFT', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    startStub('not json at all', () => {
      testState.plugin.cfg.defer.error = true
      testState.plugin.rspamd_data_post((code) => {
        assert.equal(code, DENYSOFT)
        done()
      }, testState.connection)
    })

}))

  it('bad JSON + defer.error=false → CONT', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    startStub('not json at all', () => {
      testState.plugin.cfg.defer.error = false
      testState.plugin.rspamd_data_post((code) => {
        assert.equal(code, undefined)
        done()
      }, testState.connection)
    })

}))
})

describe('checkv3 options and metadata', () => {
  beforeEach(_set_up)

  it('omits per-message headers from request options', () => {
    testState.plugin.cfg.main.path = '/checkv3'
    testState.connection.remote.ip = '203.0.113.5'
    testState.connection.hello.host = 'helo.example.com'
    testState.connection.notes.auth_user = 'bob@example.com'
    testState.connection.transaction.mail_from = new Address('<sender@example.com>')
    testState.plugin.cfg.request.settings_id = 'uribl'

    const opts = testState.plugin.get_options(testState.connection)
    assert.equal(opts.path, '/checkv3')
    assert.equal(opts.headers.Accept, 'application/json')
    const banned = ['From', 'Rcpt', 'IP', 'Hostname', 'Helo', 'User']
    for (const name of [...banned, 'Settings-ID', 'Queue-Id']) {
      assert.equal(opts.headers[name], undefined, `${name} must not be sent`)
    }
  })

  it('keeps upstream auth headers', () => {
    testState.plugin.cfg.main.path = '/checkv3'
    testState.plugin.cfg.auth = { basic_user: 'u', basic_pass: 'p' }
    const opts = testState.plugin.get_options(testState.connection)
    assert.equal(opts.headers.Authorization, 'Basic dTpw')
  })

  it('maps the v2 request headers into metadata', () => {
    testState.connection.remote.ip = '203.0.113.5'
    testState.connection.remote.host = 'fallback.example.com'
    testState.connection.hello.host = 'helo.example.com'
    testState.connection.notes.auth_user = 'bob@example.com'
    testState.connection.tls.enabled = true
    testState.connection.tls.cipher = {
      name: 'TLS_AES_256_GCM_SHA384',
      version: 'TLSv1.3',
    }
    const txn = testState.connection.transaction
    txn.mail_from = new Address('<sender@example.com>')
    txn.rcpt_to = [new Address('<one@example.com>')]
    txn.uuid = 'ABC-123'
    testState.plugin.cfg.request.settings_id = 'uribl'
    testState.plugin.cfg.request.settings = '{"groups_enabled":["surbl"]}'
    testState.plugin.cfg.request.flags = 'groups,milter'
    testState.plugin.cfg.request.pass_all = true
    testState.plugin.cfg.request.raw = true
    testState.plugin.cfg.request_headers = { 'MTA-Tag': 'outbound' }

    assert.deepEqual(testState.plugin.get_v3_metadata(testState.connection), {
      ip: '203.0.113.5',
      hostname: 'fallback.example.com',
      helo: 'helo.example.com',
      user: 'bob@example.com',
      from: 'sender@example.com',
      rcpt: ['one@example.com'],
      deliver_to: 'one@example.com',
      queue_id: 'ABC-123',
      tls: { cipher: 'TLS_AES_256_GCM_SHA384', version: 'TLSv1.3' },
      settings_id: 'uribl',
      settings: { groups_enabled: ['surbl'] },
      raw: true,
      flags: ['groups', 'milter', 'pass_all'],
      headers: { 'MTA-Tag': 'outbound' },
    })
  })

  it('drops request.settings that is not a JSON object', () => {
    testState.plugin.cfg.request.settings = 'symbols_enabled = ["FOO"]'
    const md = testState.plugin.get_v3_metadata(testState.connection)
    assert.equal(md.settings, undefined)
  })
})

describe('rspamd_data_post checkv3', () => {
  let server

  beforeEach(() => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    testState.plugin = makePlugin('rspamd')
    testState.plugin.cfg = structuredClone(testState.plugin.cfg)
    testState.connection = makeConnection({
      mailFrom: 'm@example.com',
      rcptTo: ['r@example.com'],
    })
    const txn = testState.connection.transaction
    txn.uuid = 'TEST-UUID'
    txn.message_stream.add_line('Header: 1\r\n')
    txn.message_stream.add_line('\r\n')
    txn.message_stream.add_line('Body\r\n')
    txn.message_stream.add_line_end(done)

}))

  afterEach(() => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    if (server) server.close(done)
    else done()

}))

  const startV3Stub = (reply, onRequest, cb) => {
    server = http.createServer((req, res) => {
      const chunks = []
      req.on('data', (c) => chunks.push(c))
      req.on('end', () => {
        onRequest(req, Buffer.concat(chunks))
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify(reply))
      })
    })
    server.listen(0, '127.0.0.1', () => {
      testState.plugin.cfg.main.host = '127.0.0.1'
      testState.plugin.cfg.main.port = server.address().port
      testState.plugin.cfg.main.path = '/checkv3'
      cb()
    })
  }

  const get_parts = (req, body) => {
    const boundary = req.headers['content-type'].match(/boundary=([^\s;]+)/)[1]
    const parts = {}
    for (const seg of body
      .toString('utf8')
      .split(`--${boundary}`)
      .slice(1, -1)) {
      const body_at = seg.indexOf('\r\n\r\n')
      const head = seg.slice(0, body_at)
      const data = seg.slice(body_at + 4)
      parts[head.match(/name="([^"]+)"/)[1]] = data.slice(0, -2) // framing CRLF
    }
    return parts
  }

  it('posts multipart metadata + message and honors the verdict', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    let seen
    startV3Stub(
      { action: 'reject', score: 99, required_score: 10 },
      (req, body) => {
        seen = { req, body }
      },
      () => {
        testState.plugin.rspamd_data_post((code) => {
          assert.equal(code, DENY)
          assert.equal(seen.req.url, '/checkv3')
          assert.equal(seen.req.headers.accept, 'application/json')
          assert.ok(
            seen.req.headers['content-type'].startsWith(
              'multipart/form-data; boundary=',
            ),
          )
          assert.equal(
            Number(seen.req.headers['content-length']),
            seen.body.length,
          )
          assert.equal(seen.req.headers.from, undefined)
          assert.equal(seen.req.headers.rcpt, undefined)

          const parts = get_parts(seen.req, seen.body)
          const md = JSON.parse(parts.metadata)
          assert.equal(md.from, 'm@example.com')
          assert.deepEqual(md.rcpt, ['r@example.com'])
          assert.equal(md.queue_id, 'TEST-UUID')
          assert.equal(parts.message, 'Header: 1\r\n\r\nBody\r\n')
          done()
        }, testState.connection)
      },
    )

}))

  it('carries a non-ASCII envelope that would crash header transport', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    // on /checkv2 this envelope throws ERR_INVALID_CHAR in the From header
    testState.connection.transaction.mail_from = new Address('<пример@example.com>')
    let seen
    startV3Stub(
      { action: 'no action', score: 0, required_score: 10 },
      (req, body) => {
        seen = { req, body }
      },
      () => {
        testState.plugin.rspamd_data_post((code) => {
          assert.equal(code, undefined)
          const md = JSON.parse(get_parts(seen.req, seen.body).metadata)
          assert.equal(md.from, 'пример@example.com')
          done()
        }, testState.connection)
      },
    )

}))
})
