import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/constants'
import { PassThrough } from 'node:stream'
import { afterEach, beforeEach, describe, it } from 'vitest'

import { Address } from '@tarakamail/email-address'
import { makeConnection, makePlugin } from '@tarakamail/test-fixtures'

import assert from 'node:assert'
import net from 'node:net'

const testState = {}


const _set_up = () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
  testState.plugin = makePlugin('spamassassin', { register: false })
  testState.plugin.cfg = {
    main: {
      spamc_auth_header: 'X-Haraka-Relaying123',
    },
    check: {},
  }

  testState.connection = makeConnection({ withTxn: true })

  done()

})

describe('spamassassin', () => {
  beforeEach(_set_up)

  describe('register', () => {
    it('loads the spamassassin plugin', () => {
      assert.equal('spamassassin', testState.plugin.name)
    })

    it('register loads spamassassin.ini', () => {
      testState.plugin.register()
      assert.ok(testState.plugin.cfg)
      assert.ok(testState.plugin.cfg.main.spamd_socket)
    })
  })

  describe('load_spamassassin_ini', () => {
    beforeEach(_set_up)

    it('loads spamassassin.ini', () => {
      assert.equal(undefined, testState.plugin.cfg.main.spamd_socket)
      testState.plugin.load_spamassassin_ini()
      assert.ok(testState.plugin.cfg.main.spamd_socket)
      assert.equal(testState.plugin.cfg.main.spamc_auth_header, 'X-Haraka-Relay')
    })
  })

  describe('should_skip', () => {
    it('max_size not set', () => {
      assert.equal(false, testState.plugin.should_skip(testState.connection))
    })

    it('max_size 10, data_bytes 9 = false', () => {
      testState.plugin.cfg.main = { max_size: 10 }
      testState.connection.transaction.data_bytes = 9
      assert.equal(false, testState.plugin.should_skip(testState.connection))
    })

    it('max_size 10, data_bytes 11 = true', () => {
      testState.plugin.cfg.main = { max_size: 10 }
      testState.connection.transaction.data_bytes = 11
      assert.equal(true, testState.plugin.should_skip(testState.connection))
    })
  })

  describe('get_spamd_headers', () => {
    it('returns a spamd protocol request', () => {
      testState.connection.transaction.mail_from = new Address('<matt@example.com>')
      testState.connection.transaction.uuid = 'THIS-IS-A-TEST-UUID'
      const headers = testState.plugin.get_spamd_headers(
        testState.connection,
        'test_user',
      )
      const expected_headers = [
        'HEADERS SPAMC/1.4',
        'User: test_user',
        '',
        'X-Envelope-From: matt@example.com',
        'X-Haraka-UUID: THIS-IS-A-TEST-UUID',
      ]
      assert.deepEqual(headers, expected_headers)
    })
  })

  describe('get_spamd_headers_relaying', () => {
    beforeEach(_set_up)

    it('returns a spamd protocol request when relaying', () => {
      testState.connection.transaction.mail_from = new Address('<matt@example.com>')
      testState.connection.transaction.uuid = 'THIS-IS-A-TEST-UUID'
      testState.connection.set('relaying', true)
      const headers = testState.plugin.get_spamd_headers(
        testState.connection,
        'test_user',
      )
      const expected_headers = [
        'HEADERS SPAMC/1.4',
        'User: test_user',
        '',
        'X-Envelope-From: matt@example.com',
        'X-Haraka-UUID: THIS-IS-A-TEST-UUID',
        'X-Haraka-Relaying123: true',
      ]
      assert.deepEqual(headers, expected_headers)
    })
  })

  describe('get_spamd_username', () => {
    beforeEach(_set_up)

    it('default', () => {
      assert.equal('default', testState.plugin.get_spamd_username(testState.connection))
    })

    it('set in txn.notes.spamd_user', () => {
      testState.connection.transaction.notes.spamd_user = 'txuser'
      assert.equal('txuser', testState.plugin.get_spamd_username(testState.connection))
    })

    it('set in cfg.main.spamd_user', () => {
      testState.plugin.cfg.main.spamd_user = 'cfguser'
      assert.equal('cfguser', testState.plugin.get_spamd_username(testState.connection))
    })

    it('set to first-recipient', () => {
      testState.plugin.cfg.main.spamd_user = 'first-recipient'
      testState.connection.transaction.rcpt_to = [new Address('<matt@example.com>')]
      assert.equal(
        'matt@example.com',
        testState.plugin.get_spamd_username(testState.connection),
      )
    })
  })

  describe('score_too_high', () => {
    beforeEach(_set_up)

    it('no threshhold is not too high', () => {
      assert.ok(!testState.plugin.score_too_high(testState.connection, { score: 5 }))
    })

    it('too high score is too high', () => {
      testState.plugin.cfg.main.reject_threshold = 5
      assert.equal(
        'spam score exceeded threshold',
        testState.plugin.score_too_high(testState.connection, { score: 6 }),
      )
    })

    it('ok score with relaying is ok', () => {
      testState.connection.relaying = true
      testState.plugin.cfg.main.relay_reject_threshold = 7
      assert.equal(
        '',
        testState.plugin.score_too_high(testState.connection, { score: 6 }),
      )
    })

    it('too high score with relaying is too high', () => {
      testState.connection.relaying = true
      testState.plugin.cfg.main.relay_reject_threshold = 7
      assert.equal(
        'spam score exceeded relay threshold',
        testState.plugin.score_too_high(testState.connection, { score: 8 }),
      )
    })
  })

  // Regression for haraka/message-stream#22.
  describe('socket error cleanup', () => {
    let server

    beforeEach(() => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
      testState.plugin = makePlugin('spamassassin', { register: false })
      testState.plugin.register()
      testState.connection = makeConnection()
      testState.connection.init_transaction()
      const txn = testState.connection.transaction
      txn.mail_from = new Address('<m@example.com>')
      txn.rcpt_to = [new Address('<r@example.com>')]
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

    it('spamassassin_data_post unpipes message_stream when spamd drops the connection', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
      // Fake spamd that accepts then immediately destroys.
      server = net.createServer((s) => s.destroy())
      server.listen(0, '127.0.0.1', () => {
        testState.plugin.cfg.main.spamd_socket = `127.0.0.1:${server.address().port}`
        testState.plugin.cfg.defer = {}

        testState.plugin.spamassassin_data_post(() => {
          // After plugin returns, a second pipe must succeed — proves
          // message_stream is no longer "currently piping".
          const dest = new PassThrough()
          dest.resume()
          assert.doesNotThrow(
            () => testState.connection.transaction.message_stream.pipe(dest),
            'message_stream must be free for re-pipe afterAll socket error',
          )
          done()
        }, testState.connection)
      })

}))

    it('next() is invoked only once even if error and close both fire', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
      server = net.createServer((s) => s.destroy())
      server.listen(0, '127.0.0.1', () => {
        testState.plugin.cfg.main.spamd_socket = `127.0.0.1:${server.address().port}`
        testState.plugin.cfg.defer = {}
        let calls = 0
        testState.plugin.spamassassin_data_post(() => {
          calls++
        }, testState.connection)
        setTimeout(() => {
          assert.equal(calls, 1, `next() called ${calls} times, expected 1`)
          done()
        }, 100)
      })

}))
  })

  describe('get_spamd_username all-recipients', () => {
    beforeEach(_set_up)

    it('is unimplemented (throws)', () => {
      testState.plugin.cfg.main.spamd_user = 'all-recipients'
      assert.throws(
        () => testState.plugin.get_spamd_username(testState.connection),
        /Unimplemented/,
      )
    })
  })

  describe('load_spamassassin_ini defaults', () => {
    beforeEach(_set_up)

    it('applies defaults and coerces numeric thresholds', () => {
      testState.plugin.register()
      const m = testState.plugin.cfg.main
      assert.equal(m.old_headers_action, 'rename')
      assert.equal(m.subject_prefix, '*** SPAM ***')
      assert.equal(m.max_size, 500000)
      assert.equal(typeof m.max_size, 'number')
    })
  })

  describe('should_skip branches', () => {
    beforeEach(_set_up)

    it('no transaction -> skip', () => {
      assert.equal(testState.plugin.should_skip({}), true)
    })

    it('skips authenticated when check.authenticated=false', () => {
      testState.plugin.cfg.check.authenticated = false
      testState.connection.notes.auth_user = 'bob'
      assert.equal(testState.plugin.should_skip(testState.connection), true)
      assert.ok(
        testState.connection.transaction.results.has(testState.plugin, 'skip', 'authed'),
      )
    })

    it('skips relay when check.relay=false', () => {
      testState.plugin.cfg.check.relay = false
      testState.connection.relaying = true
      assert.equal(testState.plugin.should_skip(testState.connection), true)
      assert.ok(
        testState.connection.transaction.results.has(testState.plugin, 'skip', 'relay'),
      )
    })

    it('skips private_ip when check.private_ip=false', () => {
      testState.plugin.cfg.check.private_ip = false
      testState.connection.remote.is_private = true
      assert.equal(testState.plugin.should_skip(testState.connection), true)
      assert.ok(
        testState.connection.transaction.results.has(
          testState.plugin,
          'skip',
          'private_ip',
        ),
      )
    })
  })

  describe('header mutation', () => {
    beforeEach(_set_up)

    const saResponse = (over = {}) => ({
      flag: false,
      score: '1.0',
      reqd: '5.0',
      tests: 'NONE',
      headers: { Status: 'No, score=1.0 required=5.0', Flag: 'NO' },
      ...over,
    })

    it('fixup_old_headers: rename moves X-Spam-* to X-Old-*', () => {
      const txn = testState.connection.transaction
      txn.add_header('X-Spam-Status', 'old value')
      txn.notes.spamassassin = saResponse()
      testState.plugin.cfg = { main: { old_headers_action: 'rename' } }
      testState.plugin.fixup_old_headers(txn)
      assert.equal(txn.header.get('X-Spam-Status'), '')
      assert.match(txn.header.get('X-Old-Spam-Status'), /old value/)
    })

    it('fixup_old_headers: drop removes X-Spam-* headers', () => {
      const txn = testState.connection.transaction
      txn.add_header('X-Spam-Status', 'gone')
      txn.notes.spamassassin = saResponse()
      testState.plugin.cfg = { main: { old_headers_action: 'drop' } }
      testState.plugin.fixup_old_headers(txn)
      assert.equal(txn.header.get('X-Spam-Status'), '')
    })

    it('fixup_old_headers: keep leaves headers untouched', () => {
      const txn = testState.connection.transaction
      txn.add_header('X-Spam-Status', 'kept')
      txn.notes.spamassassin = saResponse()
      testState.plugin.cfg = { main: { old_headers_action: 'keep' } }
      testState.plugin.fixup_old_headers(txn)
      assert.match(txn.header.get('X-Spam-Status'), /kept/)
    })

    it('do_header_updates: adds Precedence junk when flagged', () => {
      testState.plugin.cfg = { main: { add_headers: false } }
      testState.plugin.do_header_updates(testState.connection, saResponse({ flag: true }))
      assert.match(testState.connection.transaction.header.get('Precedence'), /junk/)
    })

    it('do_header_updates: legacy Status rewrites score= to hits=', () => {
      testState.plugin.cfg = { main: { add_headers: true } }
      testState.plugin.do_header_updates(
        testState.connection,
        saResponse({ headers: { Status: 'No, score=1.0 required=5.0' } }),
      )
      assert.match(
        testState.connection.transaction.header.get('X-Spam-Status'),
        /hits=1\.0/,
      )
    })

    it('munge_subject: prefixes when score exceeds threshold', () => {
      const txn = testState.connection.transaction
      txn.add_header('Subject', 'hello there')
      testState.plugin.cfg = {
        main: { munge_subject_threshold: 5, subject_prefix: '*** SPAM ***' },
      }
      testState.plugin.munge_subject(testState.connection, 6)
      assert.equal(txn.header.get('Subject'), '*** SPAM *** hello there')
    })

    it('munge_subject: no double-munge', () => {
      const txn = testState.connection.transaction
      txn.add_header('Subject', '*** SPAM *** hello')
      testState.plugin.cfg = {
        main: { munge_subject_threshold: 5, subject_prefix: '*** SPAM ***' },
      }
      testState.plugin.munge_subject(testState.connection, 9)
      assert.equal(txn.header.get('Subject'), '*** SPAM *** hello')
    })

    it('munge_subject: below threshold leaves subject', () => {
      const txn = testState.connection.transaction
      txn.add_header('Subject', 'innocent')
      testState.plugin.cfg = { main: { munge_subject_threshold: 5 } }
      testState.plugin.munge_subject(testState.connection, 1)
      assert.equal(txn.header.get('Subject'), 'innocent')
    })

    it('log_results records score/required/tests', () => {
      testState.plugin.cfg = { main: { reject_threshold: 5 } }
      testState.plugin.log_results(
        testState.connection,
        saResponse({
          flag: true,
          score: '8.5',
          reqd: '5.0',
          tests: 'BAYES_99',
        }),
      )
      const r = testState.connection.transaction.results.get(testState.plugin)
      assert.equal(r.score, 8.5)
      assert.equal(r.required, 5)
      assert.equal(r.tests, 'BAYES_99')
    })
  })

  describe('spamassassin_data_post (full spamd exchange)', () => {
    let server

    const startSpamd = (payload, cb) => {
      server = net.createServer((s) => {
        s.on('data', () => {})
        s.on('end', () => s.end(payload))
      })
      server.listen(0, '127.0.0.1', () => cb(server.address().port))
    }

    const primeTxn = () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
      testState.plugin = makePlugin('spamassassin', { register: false })
      testState.plugin.register()
      testState.connection = makeConnection()
      testState.connection.init_transaction()
      const txn = testState.connection.transaction
      txn.mail_from = new Address('<m@example.com>')
      txn.rcpt_to = [new Address('<r@example.com>')]
      txn.uuid = 'TEST-UUID'
      txn.add_header('Subject', 'cheap pills')
      txn.message_stream.add_line('Subject: cheap pills\r\n')
      txn.message_stream.add_line('\r\n')
      txn.message_stream.add_line('buy now\r\n')
      txn.message_stream.add_line_end(done)

})

    afterEach(() => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
      if (server) return server.close(done)
      done()

}))

    it('parses a spam verdict and DENYs over threshold', async () => {
      await primeTxn()
      await new Promise((resolve, reject) => {
        const done = (error) => (error ? reject(error) : resolve())
        const resp =
          'SPAMD/1.1 0 EX_OK\r\n' +
          'Spam: True ; 12.3 / 5.0\r\n' +
          '\r\n' +
          'X-Spam-Status: Yes, score=12.3 required=5.0 ' +
          'tests=BAYES_99,HTML_MESSAGE autolearn=no\r\n' +
          'X-Spam-Flag: YES\r\n'
        startSpamd(resp, (port) => {
          testState.plugin.cfg.main.spamd_socket = `127.0.0.1:${port}`
          testState.plugin.cfg.main.reject_threshold = 5
          testState.plugin.cfg.defer = {}
          testState.plugin.spamassassin_data_post((code) => {
            assert.equal(code, DENY)
            const sa = testState.connection.transaction.notes.spamassassin
            assert.equal(sa.flag, true)
            assert.equal(sa.score, '12.3')
            assert.equal(sa.tests, 'BAYES_99,HTML_MESSAGE')
            done()
          }, testState.connection)
        })
      })
    })

    it('passes a clean message under threshold', async () => {
      await primeTxn()
      await new Promise((resolve, reject) => {
        const done = (error) => (error ? reject(error) : resolve())
        const resp =
          'SPAMD/1.1 0 EX_OK\r\n' +
          'Spam: False ; 0.1 / 5.0\r\n' +
          '\r\n' +
          'X-Spam-Status: No, score=0.1 required=5.0\r\n'
        startSpamd(resp, (port) => {
          testState.plugin.cfg.main.spamd_socket = `127.0.0.1:${port}`
          testState.plugin.cfg.main.reject_threshold = 5
          testState.plugin.cfg.defer = {}
          testState.plugin.spamassassin_data_post((code) => {
            assert.equal(code, undefined)
            assert.equal(
              testState.connection.transaction.notes.spamassassin.flag,
              false,
            )
            done()
          }, testState.connection)
        })
      })
    })
  })
})

describe('parse_spamassassin', () => {
  beforeEach(() => {
    testState.plugin = makePlugin('spamassassin', { register: false })
    testState.plugin.load_spamassassin_ini()
  })

  it('parses flag, score, required, and tests', () => {
    const r = testState.plugin.parse_spamassassin(
      'SPAMD/1.1 0 EX_OK\r\n' +
        'Spam: True ; 12.3 / 5.0\r\n' +
        '\r\n' +
        'X-Spam-Status: Yes, score=12.3 required=5.0 ' +
        'tests=BAYES_99,HTML_MESSAGE autolearn=no\r\n',
    )
    assert.equal(r.flag, true)
    assert.equal(r.score, '12.3')
    assert.equal(r.reqd, '5.0')
    assert.equal(r.tests, 'BAYES_99,HTML_MESSAGE')
  })

  it('parses a ham verdict', () => {
    const r = testState.plugin.parse_spamassassin(
      'SPAMD/1.1 0 EX_OK\r\nSpam: False ; 0.1 / 5.0\r\n\r\n',
    )
    assert.equal(r.flag, false)
    assert.equal(r.score, '0.1')
  })

  it('prefers the Tests header for the tests list', () => {
    const r = testState.plugin.parse_spamassassin(
      'SPAMD/1.1 0 EX_OK\r\n' +
        'Spam: True ; 9.0 / 5.0\r\n' +
        '\r\n' +
        'X-Spam-Tests: A, B, C\r\n',
    )
    assert.equal(r.tests, 'A,B,C')
  })
})

describe('handle_spamassassin', () => {
  beforeEach(() => {
    testState.plugin = makePlugin('spamassassin', { register: false })
    testState.plugin.load_spamassassin_ini()
    testState.connection = makeConnection({ withTxn: true })
  })

  it('DENYs when the score exceeds reject_threshold', () => {
    testState.plugin.cfg.main.reject_threshold = 5
    const r = testState.plugin.parse_spamassassin(
      'SPAMD/1.1 0 EX_OK\r\nSpam: True ; 12.3 / 5.0\r\n\r\n',
    )
    const [code] = testState.plugin.handle_spamassassin(testState.connection, r)
    assert.equal(code, DENY)
    assert.equal(testState.connection.transaction.notes.spamassassin.flag, true)
  })

  it('accepts under threshold and records the result', () => {
    testState.plugin.cfg.main.reject_threshold = 5
    const r = testState.plugin.parse_spamassassin(
      'SPAMD/1.1 0 EX_OK\r\nSpam: False ; 0.1 / 5.0\r\n\r\n',
    )
    const args = testState.plugin.handle_spamassassin(testState.connection, r)
    assert.deepEqual(args, [])
    assert.equal(testState.connection.transaction.notes.spamassassin.flag, false)
  })
})
