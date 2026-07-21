import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/constants'
import { afterEach, beforeEach, describe, it } from 'vitest'

import { makeConnection, makePlugin } from '@tarakamail/test-fixtures'

import assert from 'node:assert/strict'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'

const testState = {}




// A minimal fake Dovecot auth-userdb server.
//
//   1. on connect it sends the VERSION handshake line
//   2. when the plugin replies with its USER request, it answers with
//      `reply` (a complete protocol line)
//
// `opts.silent`        - accept the socket but never write anything (timeout)
// `opts.onConnect(sock)`- escape hatch for bespoke behaviour
function fakeDovecot(reply, opts = {}) {
  const server = net.createServer((sock) => {
    sock.on('error', () => {}) // a reset peer is expected in some cases
    if (opts.onConnect) return opts.onConnect(sock)
    if (opts.silent) return
    sock.write('VERSION\t1\t0\n')
    sock.once('data', () => {
      sock.write(reply, () => {
        if (opts.thenDestroy) sock.destroy(new Error('peer reset'))
        if (opts.thenExtra) sock.write(opts.thenExtra)
      })
    })
  })
  return server
}

function listen(server) {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server.address().port))
  })
}

function _set_up() {
  testState.plugin = makePlugin('dovecot', { register: false })
  testState.connection = makeConnection({ withTxn: true })
  testState.servers = []
}

async function startServer(reply, opts) {
  const server = fakeDovecot(reply, opts)
  const port = await listen(server)
  testState.servers.push(server)
  return port
}

async function startUnixServer(reply) {
  const sockPath = path.join(
    os.tmpdir(),
    `dovecot-test-${process.pid}-${testState.servers.length}.sock`,
  )
  const server = fakeDovecot(reply)
  await new Promise((resolve) => server.listen(sockPath, resolve))
  testState.servers.push(server)
  return sockPath
}

function _tear_down() {
  for (const s of testState.servers || []) s.close()
}

describe('register', function () {
  beforeEach(_set_up)

  it('loads dovecot.ini on register', function () {
    testState.plugin.register()
    assert.equal(testState.plugin.cfg.main.check_outbound, true)
  })

  it('registers the mail and rcpt hooks', function () {
    testState.plugin.register()
    assert.deepEqual(testState.plugin.hooks.rcpt, ['check_rcpt_on_dovecot'])
    assert.deepEqual(testState.plugin.hooks.mail, ['check_mail_on_dovecot'])
  })
})

describe('load_dovecot_ini', function () {
  beforeEach(_set_up)

  it('reads the bundled config', function () {
    testState.plugin.load_dovecot_ini()
    assert.equal(testState.plugin.cfg.main.path, '/var/run/dovecot/auth-userdb')
  })
})

describe('check_dovecot_response', function () {
  beforeEach(_set_up)

  it('VERSION handshake -> CONT', function () {
    const [code] = testState.plugin.check_dovecot_response('VERSION\t1\t0\n')
    assert.equal(code, CONT)
  })

  it('USER reply -> OK', function () {
    const [code, msg] = testState.plugin.check_dovecot_response(
      'USER\t1\tuser@example.com\tuid=1000\n',
    )
    assert.equal(code, OK)
    assert.equal(msg, 'Mailbox found.')
  })

  it('FAIL reply -> DENYSOFT', function () {
    const [code] = testState.plugin.check_dovecot_response('FAIL\t1\n')
    assert.equal(code, DENYSOFT)
  })

  it('unknown / NOTFOUND reply -> undefined', function () {
    const [code, msg] = testState.plugin.check_dovecot_response('NOTFOUND\t1\n')
    assert.equal(code, undefined)
    assert.equal(msg, 'Mailbox not found.')
  })

  it('a USER reply without a trailing newline is not OK', function () {
    const [code] = testState.plugin.check_dovecot_response('USER\t1\tx@y.z')
    assert.equal(code, undefined)
  })
})

describe('get_dovecot_response', function () {
  beforeEach(_set_up)
  afterEach(_tear_down)

  it('resolves [OK] when the mailbox is found', async function () {
    const port = await startServer.call(
      this,
      'USER\t1\tuser@example.com\tuid=1000\n',
    )
    testState.plugin.cfg = { main: { host: '127.0.0.1', port } }

    const result = await testState.plugin.get_dovecot_response(
      testState.connection,
      'example.com',
      'user@example.com',
    )
    assert.deepEqual(result, [OK, 'Mailbox found.'])
  })

  it('resolves [undefined] when the mailbox is not found', async function () {
    const port = await startServer.call(this, 'NOTFOUND\t1\n')
    testState.plugin.cfg = { main: { host: '127.0.0.1', port } }

    const result = await testState.plugin.get_dovecot_response(
      testState.connection,
      'example.com',
      'nope@example.com',
    )
    assert.deepEqual(result, [undefined, 'Mailbox not found.'])
  })

  it('resolves [DENYSOFT] on a FAIL reply', async function () {
    const port = await startServer.call(this, 'FAIL\t1\n')
    testState.plugin.cfg = { main: { host: '127.0.0.1', port } }

    const result = await testState.plugin.get_dovecot_response(
      testState.connection,
      'example.com',
      'user@example.com',
    )
    assert.equal(result[0], DENYSOFT)
  })

  it('prefers a per-domain socket over main', async function () {
    const port = await startServer.call(this, 'USER\t1\tuser@example.com\n')
    testState.plugin.cfg = {
      main: { host: '127.0.0.1', port: 1 }, // unroutable on purpose
      'example.com': { host: '127.0.0.1', port },
    }

    const result = await testState.plugin.get_dovecot_response(
      testState.connection,
      'example.com',
      'user@example.com',
    )
    assert.deepEqual(result, [OK, 'Mailbox found.'])
  })

  it('rejects when the connection is refused', async function () {
    // bind+close to obtain a port guaranteed to have no listener
    const tmp = net.createServer()
    const port = await listen(tmp)
    await new Promise((r) => tmp.close(r))
    testState.plugin.cfg = { main: { host: '127.0.0.1', port } }

    await assert.rejects(
      testState.plugin.get_dovecot_response(
        testState.connection,
        'example.com',
        'user@example.com',
      ),
    )
  })

  it('rejects with a timeout when the server never answers', async function () {
    const port = await startServer.call(this, '', { silent: true })
    testState.plugin.cfg = { main: { host: '127.0.0.1', port, timeout: 0.05 } }

    await assert.rejects(
      testState.plugin.get_dovecot_response(
        testState.connection,
        'example.com',
        'user@example.com',
      ),
      /timeout/,
    )
  })

  it('settles once: an error afterAll the reply does not reject', async function () {
    const port = await startServer.call(this, 'USER\t1\tuser@example.com\n', {
      thenDestroy: true,
    })
    testState.plugin.cfg = { main: { host: '127.0.0.1', port } }

    const result = await testState.plugin.get_dovecot_response(
      testState.connection,
      'example.com',
      'user@example.com',
    )
    assert.deepEqual(result, [OK, 'Mailbox found.'])
  })

  it('connects via a per-domain unix socket path', async function () {
    const sockPath = await startUnixServer.call(
      this,
      'USER\t1\tuser@example.com\n',
    )
    testState.plugin.cfg = {
      main: { host: '127.0.0.1', port: 1 },
      'example.com': { path: sockPath },
    }

    const result = await testState.plugin.get_dovecot_response(
      testState.connection,
      'example.com',
      'user@example.com',
    )
    assert.deepEqual(result, [OK, 'Mailbox found.'])
  })

  it('connects via the main unix socket path', async function () {
    const sockPath = await startUnixServer.call(
      this,
      'USER\t1\tuser@example.com\n',
    )
    testState.plugin.cfg = { main: { path: sockPath } }

    const result = await testState.plugin.get_dovecot_response(
      testState.connection,
      'no-such-domain.com',
      'user@example.com',
    )
    assert.deepEqual(result, [OK, 'Mailbox found.'])
  })

  it('settles once: extra data afterAll the reply is ignored', async function () {
    const port = await startServer.call(this, 'USER\t1\tuser@example.com\n', {
      thenExtra: 'FAIL\t1\n',
    })
    testState.plugin.cfg = { main: { host: '127.0.0.1', port } }

    const result = await testState.plugin.get_dovecot_response(
      testState.connection,
      'example.com',
      'user@example.com',
    )
    assert.deepEqual(result, [OK, 'Mailbox found.'])
  })
})

describe('check_mail_on_dovecot', function () {
  beforeEach(_set_up)

  const mail_params = (addr = 'user@example.com', host = 'example.com') => [
    { address: addr, host },
  ]

  it('skips when check_outbound is disabled', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    testState.plugin.cfg = { main: { check_outbound: false } }
    testState.plugin.check_mail_on_dovecot(
      (code) => {
        assert.equal(code, undefined)
        done()
      },
      testState.connection,
      mail_params(),
    )

}))

  it('skips a null sender (relayed IP)', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    testState.plugin.cfg = { main: { check_outbound: true } }
    testState.plugin.check_mail_on_dovecot(
      (code) => {
        assert.equal(code, undefined)
        const r = testState.connection.transaction.results.get('dovecot')
        assert.ok(r.skip.includes('mail_from.null'))
        done()
      },
      testState.connection,
      [{ address: '', host: 'example.com' }],
    )

}))

  it('marks the sender local on OK', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    testState.plugin.cfg = { main: { check_outbound: true } }
    testState.plugin.get_dovecot_response = async () => [OK, 'verified']
    testState.plugin.check_mail_on_dovecot(
      (code) => {
        assert.equal(code, undefined)
        assert.equal(testState.connection.transaction.notes.local_sender, true)
        done()
      },
      testState.connection,
      mail_params(),
    )

}))

  it('continues on an unknown mailbox', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    testState.plugin.cfg = { main: { check_outbound: true } }
    testState.plugin.get_dovecot_response = async () => [undefined, 'not found']
    testState.plugin.check_mail_on_dovecot(
      (code) => {
        assert.equal(code, undefined)
        const r = testState.connection.transaction.results.get('dovecot')
        assert.ok(r.err.includes('mail_from.not found'))
        done()
      },
      testState.connection,
      mail_params(),
    )

}))

  it('returns CONT on a soft-fail result', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    testState.plugin.cfg = { main: { check_outbound: true } }
    testState.plugin.get_dovecot_response = async () => [DENYSOFT, 'broken']
    testState.plugin.check_mail_on_dovecot(
      (code, msg) => {
        assert.equal(code, CONT)
        assert.equal(msg, 'mail_from.broken')
        done()
      },
      testState.connection,
      mail_params(),
    )

}))

  it('DENYSOFT when get_dovecot_response rejects', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    testState.plugin.cfg = { main: { check_outbound: true } }
    testState.plugin.get_dovecot_response = async () => {
      throw new Error('boom')
    }
    testState.plugin.check_mail_on_dovecot(
      (code, msg) => {
        assert.equal(code, DENYSOFT)
        assert.equal(msg, 'boom')
        done()
      },
      testState.connection,
      mail_params(),
    )

}))
})

describe('check_rcpt_on_dovecot', function () {
  beforeEach(_set_up)

  const rcpt = (addr = 'user@example.com', host = 'example.com') => [
    { address: addr, host },
  ]

  it('returns OK when the mailbox exists', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    testState.plugin.get_dovecot_response = async () => [OK, 'found']
    testState.plugin.check_rcpt_on_dovecot(
      (code) => {
        assert.equal(code, OK)
        done()
      },
      testState.connection,
      rcpt(),
    )

}))

  it('accepts any rcpt for a relaying local sender', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    testState.plugin.get_dovecot_response = async () => [undefined, 'not found']
    testState.connection.relaying = true
    testState.connection.transaction.notes.local_sender = true
    testState.plugin.check_rcpt_on_dovecot(
      (code) => {
        assert.equal(code, OK)
        done()
      },
      testState.connection,
      rcpt(),
    )

}))

  it('continues (no decision) when the mailbox is unknown', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    testState.plugin.get_dovecot_response = async () => [undefined, 'unknown']
    testState.plugin.check_rcpt_on_dovecot(
      (code) => {
        assert.equal(code, undefined)
        done()
      },
      testState.connection,
      rcpt(),
    )

}))

  it('returns CONT on a soft-fail result', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    testState.plugin.get_dovecot_response = async () => [DENYSOFT, 'broken']
    testState.plugin.check_rcpt_on_dovecot(
      (code, msg) => {
        assert.equal(code, CONT)
        assert.equal(msg, 'broken')
        done()
      },
      testState.connection,
      rcpt(),
    )

}))

  it('DENYSOFT when get_dovecot_response rejects', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    testState.plugin.get_dovecot_response = async () => {
      throw new Error('socket exploded')
    }
    testState.plugin.check_rcpt_on_dovecot(
      (code, msg) => {
        assert.equal(code, DENYSOFT)
        assert.equal(msg, 'error validating email address')
        done()
      },
      testState.connection,
      rcpt(),
    )

}))

  it('calls next() when there is no transaction', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    testState.connection.transaction = null
    testState.plugin.check_rcpt_on_dovecot(
      (code) => {
        assert.equal(code, undefined)
        done()
      },
      testState.connection,
      rcpt(),
    )

}))

  it('calls next() when params is missing', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    testState.plugin.check_rcpt_on_dovecot(
      (code) => {
        assert.equal(code, undefined)
        done()
      },
      testState.connection,
      undefined,
    )

}))

  it('calls next() when params[0] has no host', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    testState.plugin.check_rcpt_on_dovecot(
      (code) => {
        assert.equal(code, undefined)
        done()
      },
      testState.connection,
      [{ address: 'x@y' }],
    )

}))
})

describe('check_mail_on_dovecot — guards', function () {
  beforeEach(_set_up)

  it('calls next() when params is missing', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    testState.plugin.cfg = { main: { check_outbound: true } }
    testState.plugin.check_mail_on_dovecot(
      (code) => {
        assert.equal(code, undefined)
        done()
      },
      testState.connection,
      undefined,
    )

}))

  it('calls next() when params[0] is missing', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    testState.plugin.cfg = { main: { check_outbound: true } }
    testState.plugin.check_mail_on_dovecot(
      (code) => {
        assert.equal(code, undefined)
        done()
      },
      testState.connection,
      [],
    )

}))
})

describe('socket endpoint disclosure (S1)', function () {
  beforeEach(_set_up)
  afterEach(_tear_down)

  it('does not write socket details to transaction results', async function () {
    const port = await startServer.call(this, 'USER\t1\tuser@example.com\n')
    testState.plugin.cfg = { main: { host: '127.0.0.1', port } }
    await testState.plugin.get_dovecot_response(
      testState.connection,
      'example.com',
      'user@example.com',
    )
    const r = testState.connection.transaction.results.get('dovecot')
    const all = [].concat(
      r?.msg ?? [],
      r?.pass ?? [],
      r?.fail ?? [],
      r?.skip ?? [],
    )
    assert.ok(
      !all.some((s) => /sock:|127\.0\.0\.1:/.test(String(s))),
      `socket detail leaked: ${JSON.stringify(all)}`,
    )
  })
})

describe('chunked dovecot responses (C1)', function () {
  beforeEach(_set_up)
  afterEach(_tear_down)

  // Custom server that splits the protocol response across multiple TCP
  // chunks to verify the plugin re-assembles complete lines beforeAll parsing.
  function chunkedServer(chunks) {
    return fakeDovecot('', {
      onConnect(sock) {
        sock.write('VERSION\t1\t0\n')
        sock.once('data', () => {
          let i = 0
          const sendNext = () => {
            if (i >= chunks.length) return
            sock.write(chunks[i++], sendNext)
          }
          sendNext()
        })
      },
    })
  }

  it('reassembles a reply split across multiple chunks', async function () {
    const server = chunkedServer(['USER', '\t1\tuser@', 'example.com\n'])
    const port = await listen(server)
    testState.servers.push(server)
    testState.plugin.cfg = { main: { host: '127.0.0.1', port } }

    const result = await testState.plugin.get_dovecot_response(
      testState.connection,
      'example.com',
      'user@example.com',
    )
    assert.deepEqual(result, [OK, 'Mailbox found.'])
  })

  it('handles a NOTFOUND reply split across chunks', async function () {
    const server = chunkedServer(['NOT', 'FOUND', '\t1\n'])
    const port = await listen(server)
    testState.servers.push(server)
    testState.plugin.cfg = { main: { host: '127.0.0.1', port } }

    const result = await testState.plugin.get_dovecot_response(
      testState.connection,
      'example.com',
      'nope@example.com',
    )
    assert.deepEqual(result, [undefined, 'Mailbox not found.'])
  })
})
