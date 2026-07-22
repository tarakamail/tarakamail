import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'
import { PassThrough } from 'node:stream'
import { afterEach, beforeEach, describe, it } from 'vitest'

import { Address } from '@tarakamail/core/address'
import { makeConnection, makePlugin } from '@tarakamail/test-fixtures'

import assert from 'node:assert'
import net from 'node:net'

const testState = {}


const _setUp = () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
  testState.plugin = makePlugin('spamassassin', { register: false })
  testState.plugin.cfg = {
    main: {
      spamcAuthHeader: 'X-Haraka-Relaying123',
    },
    check: {},
  }

  testState.connection = makeConnection({ withTxn: true })

  done()

})

describe('spamassassin', () => {
  beforeEach(_setUp)

  describe('register', () => {
    it('loads the spamassassin plugin', () => {
      assert.equal('spamassassin', testState.plugin.name)
    })

    it('register loads spamassassin.ini', () => {
      testState.plugin.register()
      assert.ok(testState.plugin.cfg)
      assert.ok(testState.plugin.cfg.main.spamdSocket)
    })
  })

  describe('load_spamassassin_ini', () => {
    beforeEach(_setUp)

    it('loads spamassassin.ini', () => {
      assert.equal(undefined, testState.plugin.cfg.main.spamdSocket)
      testState.plugin.loadSpamassassinIni()
      assert.ok(testState.plugin.cfg.main.spamdSocket)
      assert.equal(testState.plugin.cfg.main.spamcAuthHeader, 'X-Haraka-Relay')
    })
  })

  describe('should_skip', () => {
    it('max_size not set', () => {
      assert.equal(false, testState.plugin.shouldSkip(testState.connection))
    })

    it('max_size 10, data_bytes 9 = false', () => {
      testState.plugin.cfg.main = { maxSize: 10 }
      testState.connection.transaction.dataBytes = 9
      assert.equal(false, testState.plugin.shouldSkip(testState.connection))
    })

    it('max_size 10, data_bytes 11 = true', () => {
      testState.plugin.cfg.main = { maxSize: 10 }
      testState.connection.transaction.dataBytes = 11
      assert.equal(true, testState.plugin.shouldSkip(testState.connection))
    })
  })

  describe('get_spamd_headers', () => {
    it('returns a spamd protocol request', () => {
      testState.connection.transaction.mailFrom = new Address('<matt@example.com>')
      testState.connection.transaction.uuid = 'THIS-IS-A-TEST-UUID'
      const headers = testState.plugin.getSpamdHeaders(
        testState.connection,
        'test_user',
      )
      const expectedHeaders = [
        'HEADERS SPAMC/1.4',
        'User: test_user',
        '',
        'X-Envelope-From: matt@example.com',
        'X-Haraka-UUID: THIS-IS-A-TEST-UUID',
      ]
      assert.deepEqual(headers, expectedHeaders)
    })
  })

  describe('get_spamd_headers_relaying', () => {
    beforeEach(_setUp)

    it('returns a spamd protocol request when relaying', () => {
      testState.connection.transaction.mailFrom = new Address('<matt@example.com>')
      testState.connection.transaction.uuid = 'THIS-IS-A-TEST-UUID'
      testState.connection.set('relaying', true)
      const headers = testState.plugin.getSpamdHeaders(
        testState.connection,
        'test_user',
      )
      const expectedHeaders = [
        'HEADERS SPAMC/1.4',
        'User: test_user',
        '',
        'X-Envelope-From: matt@example.com',
        'X-Haraka-UUID: THIS-IS-A-TEST-UUID',
        'X-Haraka-Relaying123: true',
      ]
      assert.deepEqual(headers, expectedHeaders)
    })
  })

  describe('get_spamd_username', () => {
    beforeEach(_setUp)

    it('default', () => {
      assert.equal('default', testState.plugin.getSpamdUsername(testState.connection))
    })

    it('set in txn.notes.spamd_user', () => {
      testState.connection.transaction.notes.spamdUser = 'txuser'
      assert.equal('txuser', testState.plugin.getSpamdUsername(testState.connection))
    })

    it('set in cfg.main.spamd_user', () => {
      testState.plugin.cfg.main.spamdUser = 'cfguser'
      assert.equal('cfguser', testState.plugin.getSpamdUsername(testState.connection))
    })

    it('set to first-recipient', () => {
      testState.plugin.cfg.main.spamdUser = 'first-recipient'
      testState.connection.transaction.rcptTo = [new Address('<matt@example.com>')]
      assert.equal(
        'matt@example.com',
        testState.plugin.getSpamdUsername(testState.connection),
      )
    })
  })

  describe('score_too_high', () => {
    beforeEach(_setUp)

    it('no threshhold is not too high', () => {
      assert.ok(!testState.plugin.scoreTooHigh(testState.connection, { score: 5 }))
    })

    it('too high score is too high', () => {
      testState.plugin.cfg.main.rejectThreshold = 5
      assert.equal(
        'spam score exceeded threshold',
        testState.plugin.scoreTooHigh(testState.connection, { score: 6 }),
      )
    })

    it('ok score with relaying is ok', () => {
      testState.connection.relaying = true
      testState.plugin.cfg.main.relayRejectThreshold = 7
      assert.equal(
        '',
        testState.plugin.scoreTooHigh(testState.connection, { score: 6 }),
      )
    })

    it('too high score with relaying is too high', () => {
      testState.connection.relaying = true
      testState.plugin.cfg.main.relayRejectThreshold = 7
      assert.equal(
        'spam score exceeded relay threshold',
        testState.plugin.scoreTooHigh(testState.connection, { score: 8 }),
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
      testState.connection.initTransaction()
      const txn = testState.connection.transaction
      txn.mailFrom = new Address('<m@example.com>')
      txn.rcptTo = [new Address('<r@example.com>')]
      txn.uuid = 'TEST-UUID'
      txn.messageStream.addLine('Header: 1\r\n')
      txn.messageStream.addLine('\r\n')
      txn.messageStream.addLine('Body\r\n')
      txn.messageStream.addLineEnd(done)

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
        testState.plugin.cfg.main.spamdSocket = `127.0.0.1:${server.address().port}`
        testState.plugin.cfg.defer = {}

        testState.plugin.spamassassinDataPost(() => {
          // After plugin returns, a second pipe must succeed — proves
          // message_stream is no longer "currently piping".
          const dest = new PassThrough()
          dest.resume()
          assert.doesNotThrow(
            () => testState.connection.transaction.messageStream.pipe(dest),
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
        testState.plugin.cfg.main.spamdSocket = `127.0.0.1:${server.address().port}`
        testState.plugin.cfg.defer = {}
        let calls = 0
        testState.plugin.spamassassinDataPost(() => {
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
    beforeEach(_setUp)

    it('is unimplemented (throws)', () => {
      testState.plugin.cfg.main.spamdUser = 'all-recipients'
      assert.throws(
        () => testState.plugin.getSpamdUsername(testState.connection),
        /Unimplemented/,
      )
    })
  })

  describe('load_spamassassin_ini defaults', () => {
    beforeEach(_setUp)

    it('applies defaults and coerces numeric thresholds', () => {
      testState.plugin.register()
      const m = testState.plugin.cfg.main
      assert.equal(m.oldHeadersAction, 'rename')
      assert.equal(m.subjectPrefix, '*** SPAM ***')
      assert.equal(m.maxSize, 500000)
      assert.equal(typeof m.maxSize, 'number')
    })
  })

  describe('should_skip branches', () => {
    beforeEach(_setUp)

    it('no transaction -> skip', () => {
      assert.equal(testState.plugin.shouldSkip({}), true)
    })

    it('skips authenticated when check.authenticated=false', () => {
      testState.plugin.cfg.check.authenticated = false
      testState.connection.notes.authUser = 'bob'
      assert.equal(testState.plugin.shouldSkip(testState.connection), true)
      assert.ok(
        testState.connection.transaction.results.has(testState.plugin, 'skip', 'authed'),
      )
    })

    it('skips relay when check.relay=false', () => {
      testState.plugin.cfg.check.relay = false
      testState.connection.relaying = true
      assert.equal(testState.plugin.shouldSkip(testState.connection), true)
      assert.ok(
        testState.connection.transaction.results.has(testState.plugin, 'skip', 'relay'),
      )
    })

    it('skips private_ip when check.private_ip=false', () => {
      testState.plugin.cfg.check.privateIp = false
      testState.connection.remote.isPrivate = true
      assert.equal(testState.plugin.shouldSkip(testState.connection), true)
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
    beforeEach(_setUp)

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
      txn.addHeader('X-Spam-Status', 'old value')
      txn.notes.spamassassin = saResponse()
      testState.plugin.cfg = { main: { oldHeadersAction: 'rename' } }
      testState.plugin.fixupOldHeaders(txn)
      assert.equal(txn.header.get('X-Spam-Status'), '')
      assert.match(txn.header.get('X-Old-Spam-Status'), /old value/)
    })

    it('fixup_old_headers: drop removes X-Spam-* headers', () => {
      const txn = testState.connection.transaction
      txn.addHeader('X-Spam-Status', 'gone')
      txn.notes.spamassassin = saResponse()
      testState.plugin.cfg = { main: { oldHeadersAction: 'drop' } }
      testState.plugin.fixupOldHeaders(txn)
      assert.equal(txn.header.get('X-Spam-Status'), '')
    })

    it('fixup_old_headers: keep leaves headers untouched', () => {
      const txn = testState.connection.transaction
      txn.addHeader('X-Spam-Status', 'kept')
      txn.notes.spamassassin = saResponse()
      testState.plugin.cfg = { main: { oldHeadersAction: 'keep' } }
      testState.plugin.fixupOldHeaders(txn)
      assert.match(txn.header.get('X-Spam-Status'), /kept/)
    })

    it('do_header_updates: adds Precedence junk when flagged', () => {
      testState.plugin.cfg = { main: { addHeaders: false } }
      testState.plugin.doHeaderUpdates(testState.connection, saResponse({ flag: true }))
      assert.match(testState.connection.transaction.header.get('Precedence'), /junk/)
    })

    it('do_header_updates: legacy Status rewrites score= to hits=', () => {
      testState.plugin.cfg = { main: { addHeaders: true } }
      testState.plugin.doHeaderUpdates(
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
      txn.addHeader('Subject', 'hello there')
      testState.plugin.cfg = {
        main: { mungeSubjectThreshold: 5, subjectPrefix: '*** SPAM ***' },
      }
      testState.plugin.mungeSubject(testState.connection, 6)
      assert.equal(txn.header.get('Subject'), '*** SPAM *** hello there')
    })

    it('munge_subject: no double-munge', () => {
      const txn = testState.connection.transaction
      txn.addHeader('Subject', '*** SPAM *** hello')
      testState.plugin.cfg = {
        main: { mungeSubjectThreshold: 5, subjectPrefix: '*** SPAM ***' },
      }
      testState.plugin.mungeSubject(testState.connection, 9)
      assert.equal(txn.header.get('Subject'), '*** SPAM *** hello')
    })

    it('munge_subject: below threshold leaves subject', () => {
      const txn = testState.connection.transaction
      txn.addHeader('Subject', 'innocent')
      testState.plugin.cfg = { main: { mungeSubjectThreshold: 5 } }
      testState.plugin.mungeSubject(testState.connection, 1)
      assert.equal(txn.header.get('Subject'), 'innocent')
    })

    it('log_results records score/required/tests', () => {
      testState.plugin.cfg = { main: { rejectThreshold: 5 } }
      testState.plugin.logResults(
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
      testState.connection.initTransaction()
      const txn = testState.connection.transaction
      txn.mailFrom = new Address('<m@example.com>')
      txn.rcptTo = [new Address('<r@example.com>')]
      txn.uuid = 'TEST-UUID'
      txn.addHeader('Subject', 'cheap pills')
      txn.messageStream.addLine('Subject: cheap pills\r\n')
      txn.messageStream.addLine('\r\n')
      txn.messageStream.addLine('buy now\r\n')
      txn.messageStream.addLineEnd(done)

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
          testState.plugin.cfg.main.spamdSocket = `127.0.0.1:${port}`
          testState.plugin.cfg.main.rejectThreshold = 5
          testState.plugin.cfg.defer = {}
          testState.plugin.spamassassinDataPost((code) => {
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
          testState.plugin.cfg.main.spamdSocket = `127.0.0.1:${port}`
          testState.plugin.cfg.main.rejectThreshold = 5
          testState.plugin.cfg.defer = {}
          testState.plugin.spamassassinDataPost((code) => {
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
    testState.plugin.loadSpamassassinIni()
  })

  it('parses flag, score, required, and tests', () => {
    const r = testState.plugin.parseSpamassassin(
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
    const r = testState.plugin.parseSpamassassin(
      'SPAMD/1.1 0 EX_OK\r\nSpam: False ; 0.1 / 5.0\r\n\r\n',
    )
    assert.equal(r.flag, false)
    assert.equal(r.score, '0.1')
  })

  it('prefers the Tests header for the tests list', () => {
    const r = testState.plugin.parseSpamassassin(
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
    testState.plugin.loadSpamassassinIni()
    testState.connection = makeConnection({ withTxn: true })
  })

  it('DENYs when the score exceeds reject_threshold', () => {
    testState.plugin.cfg.main.rejectThreshold = 5
    const r = testState.plugin.parseSpamassassin(
      'SPAMD/1.1 0 EX_OK\r\nSpam: True ; 12.3 / 5.0\r\n\r\n',
    )
    const [code] = testState.plugin.handleSpamassassin(testState.connection, r)
    assert.equal(code, DENY)
    assert.equal(testState.connection.transaction.notes.spamassassin.flag, true)
  })

  it('accepts under threshold and records the result', () => {
    testState.plugin.cfg.main.rejectThreshold = 5
    const r = testState.plugin.parseSpamassassin(
      'SPAMD/1.1 0 EX_OK\r\nSpam: False ; 0.1 / 5.0\r\n\r\n',
    )
    const args = testState.plugin.handleSpamassassin(testState.connection, r)
    assert.deepEqual(args, [])
    assert.equal(testState.connection.transaction.notes.spamassassin.flag, false)
  })
})
