import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'
const moduleDir = fileURLToPath(new URL('.', import.meta.url))
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, it, vi } from 'vitest'
import { PassThrough } from 'node:stream'

import { Address } from '@tarakamail/core/address'
import { makeConnection, makePlugin } from '@tarakamail/test-fixtures'
    import { DKIMSignStream } from '../src/dkim'

import assert from 'node:assert/strict'

const mock = {
  method(object: any, method: string, implementation: any) {
    return vi.spyOn(object, method as never).mockImplementation(implementation)
  },
  restoreAll: () => vi.restoreAllMocks(),
}

import crypto from 'node:crypto'
import dns from 'node:dns'
import fsSync from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'

import utils from '@tarakamail/core/utils'

    import message from '@tarakamail/core/message'





// The 512-bit RSA key stored in test/config/dkim/example.com/private.
// Its value is produced by load_key(), which calls config.get(file, 'data').join('\n').
const insecure512bTestKey =
  '-----BEGIN RSA PRIVATE KEY-----\nMIGqAgEAAiEAsw3E27MbZuxmWpYfjNX5XzKTMxIv8bIAU/MpjiJE5rkCAwEAAQIg\nIVsyTj96nlzx4HRRIlqGXw7wx3C+vGhoM/Ql/eFXRVECEQDbUYF19fyzPDKAqb7p\nEu5tAhEA0QBD5Ns4QgpC8m1Qob05/QIQf1jWWU5aSyC7GmZ2ChQKCQIQIACNZNaY\nZ6xQkfRhG1LxNQIRAIyKwDCULf7Jl5ygc1MIIdk=\n-----END RSA PRIVATE KEY-----'

// ─── Shared setup ────────────────────────────────────────────────────────────

let plugin
let connection

beforeEach(() => {
  plugin = makePlugin('dkim', { register: false })
  plugin.config.rootPath = path.resolve(moduleDir, 'config')
  delete plugin.config.overridesPath

  connection = makeConnection({ withTxn: true })
})

// ─── Plugin bootstrap ─────────────────────────────────────────────────────────

describe('plugin', () => {
  it('loads', () => {
    assert.ok(plugin)
  })

  it('loads dkim.ini', () => {
    plugin.loadDkimIni()
    assert.ok(plugin.cfg)
  })

  it('initializes sign.enabled boolean', () => {
    plugin.loadDkimIni()
    assert.equal(plugin.cfg.sign.enabled, true, JSON.stringify(plugin.cfg))
  })
})

describe('uses haraka-test-fixtures', () => {
  it('sets up a connection', () => {
    const conn = makeConnection()
    assert.ok(conn.server)
  })

  it('sets up a transaction', () => {
    const conn = makeConnection({ withTxn: true })
    assert.ok(conn.transaction.header)
  })
})

const expectedCfg = {
  main: {},
  sign: {
    enabled: true,
    selector: 'mail',
    domain: 'example.com',
    headers:
      'From, Sender, Reply-To, Subject, Date, Message-ID, To, Cc, MIME-Version',
  },
  verify: {
    enabled: true,
    timeout: 9,
  },
  headersToSign: [
    'from',
    'sender',
    'reply-to',
    'subject',
    'date',
    'message-id',
    'to',
    'cc',
    'mime-version',
  ],
}

describe('register', () => {
  beforeEach(() => {
    plugin.config.rootPath = path.resolve(moduleDir, 'config')
  })

  it('registers and populates cfg', () => {
    assert.equal(plugin.cfg, undefined)
    plugin.register()
    assert.deepEqual(plugin.cfg, expectedCfg)
  })
})

describe('load_dkim_ini', () => {
  beforeEach(() => {
    plugin.config.rootPath = path.resolve(moduleDir, 'config')
  })

  it('loads dkim.ini and populates cfg', () => {
    assert.equal(plugin.cfg, undefined)
    plugin.loadDkimIni()
    assert.deepEqual(plugin.cfg, expectedCfg)
  })
})

// ─── get_sender_domain ────────────────────────────────────────────────────────

describe('get_sender_domain', () => {
  beforeEach(() => {
    connection.transaction.mailFrom = {}
  })

  it('no transaction returns undefined', () => {
    delete connection.transaction
    assert.equal(plugin.getSenderDomain(connection), undefined)
  })

  it('no headers returns undefined', () => {
    assert.equal(plugin.getSenderDomain(connection), undefined)
  })

  it('no From header returns undefined', () => {
    connection.transaction.header.add('Date', utils.dateToStr(new Date()))
    assert.equal(plugin.getSenderDomain(connection), undefined)
  })

  it('no From header but env MAIL FROM returns envelope domain', () => {
    connection.transaction.mailFrom = new Address('<test@example.com>')
    assert.equal(plugin.getSenderDomain(connection), 'example.com')
  })

  it('env MAIL FROM domain is lowercased', () => {
    connection.transaction.mailFrom = new Address('<test@Example.cOm>')
    assert.equal(plugin.getSenderDomain(connection), 'example.com')
  })

  it('From header that is not an FQDN returns undefined from key dir lookup', async () => {
    connection.transaction.header.add('From', 'root (Cron Daemon)')
    const r = plugin.getSenderDomain(connection)
    assert.equal(await plugin.getKeyDir(connection, r), undefined)
  })

  it('simple From header returns domain', () => {
    connection.transaction.header.add('From', 'John Doe <jdoe@example.com>')
    assert.equal(plugin.getSenderDomain(connection), 'example.com')
  })

  it('From header domain is lowercased', () => {
    connection.transaction.header.add('From', 'John Doe <jdoe@Example.Com>')
    assert.equal(plugin.getSenderDomain(connection), 'example.com')
  })

  it('quoted-name From header returns domain', () => {
    connection.transaction.header.add(
      'From',
      '"Joe Q. Public" <john.q.public@example.com>',
    )
    assert.equal(plugin.getSenderDomain(connection), 'example.com')
  })

  it('From header with RFC 5322 comments returns domain', () => {
    connection.transaction.header.add(
      'From',
      'Pete(A nice \\) chap) <pete(his account)@silly.test(his host)>',
    )
    assert.equal(plugin.getSenderDomain(connection), 'silly.test')
  })

  it('multi-address From uses Sender header domain', () => {
    connection.transaction.header.add(
      'From',
      'ben@example.com,carol@example.com',
    )
    connection.transaction.header.add('Sender', 'dave@example.net')
    assert.equal(plugin.getSenderDomain(connection), 'example.net')
  })

  it('RFC 6854 group syntax From falls back to Sender header', () => {
    // TODO: From addr parser does not fully support RFC 6854 Group Syntax
    connection.transaction.header.add(
      'From',
      'Managing Partners:ben@example.com,carol@example.com;',
    )
    connection.transaction.header.add('Sender', 'dave@example.net')
    assert.equal(plugin.getSenderDomain(connection), 'example.net')
  })
})

// ─── get_key_dir ─────────────────────────────────────────────────────────────

describe('get_key_dir', () => {
  it('empty domain returns undefined dir', async () => {
    assert.equal(await plugin.getKeyDir(connection, ''), undefined)
  })

  it('domain with no key dir returns undefined', async () => {
    connection.transaction.mailFrom = new Address('<matt@non-exist.com>')
    assert.equal(
      await plugin.getKeyDir(connection, 'non-exist.com'),
      undefined,
    )
  })

  it('resolves example.com key dir from the explicit config root', async () => {
    connection.transaction.mailFrom = new Address('<matt@example.com>')
    const expected = path.resolve(moduleDir, 'config', 'dkim', 'example.com')
    assert.equal(await plugin.getKeyDir(connection, 'example.com'), expected)
  })

  it('does not walk into a single-label TLD directory', async () => {
    // Create config/dkim/com/ to simulate the audit's worst case: a stray
    // single-label dir that the old walk would have matched for any *.com.
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'tarakamail-dkim-root-'))
    const tldDir = path.join(tempRoot, 'com')
    plugin.dkimKeyDir = tempRoot
    await fs.mkdir(tldDir)
    try {
      assert.equal(
        await plugin.getKeyDir(connection, 'unmatched.com'),
        undefined,
      )
    } finally {
      await fs.rm(tempRoot, { recursive: true, force: true })
    }
  })
})

// ─── get_headers_to_sign ─────────────────────────────────────────────────────

describe('get_headers_to_sign', () => {
  it('no configuration returns [from]', () => {
    plugin.cfg = { sign: {} }
    assert.deepEqual(plugin.getHeadersToSign(), ['from'])
  })

  it('from,subject configuration returns both', () => {
    plugin.cfg = { sign: { headers: 'from,subject' } }
    assert.deepEqual(plugin.getHeadersToSign(), ['from', 'subject'])
  })

  it('subject-only configuration appends from', () => {
    plugin.cfg = { sign: { headers: 'subject' } }
    assert.deepEqual(plugin.getHeadersToSign(), ['subject', 'from'])
  })
})

// ─── get_sign_properties ─────────────────────────────────────────────────────

describe('get_sign_properties', () => {
  beforeEach(() => {
    // root_path must point to test/config so load_key can find dkim/example.com/private
    plugin.config.rootPath = path.resolve(moduleDir, 'config')
    plugin.loadDkimIni()
    plugin.loadDkimDefaultKey()
  })

  it('example.com domain resolves to per-domain key', async () => {
    connection.transaction.mailFrom = new Address('<test@example.com>')
    const props = await plugin.getSignProperties(connection)
    assert.deepEqual(props, {
      domain: 'example.com',
      selector: 'aug2019',
      privateKey: insecure512bTestKey,
    })
  })

  it('no domain discovered falls back to default key', async () => {
    connection.transaction.mailFrom = {}
    const props = await plugin.getSignProperties(connection)
    assert.deepEqual(props, {
      domain: plugin.cfg.sign.domain,
      selector: plugin.cfg.sign.selector,
      privateKey: plugin.privateKey,
    })
  })
})

// ─── has_key_data ─────────────────────────────────────────────────────────────

describe('has_key_data', () => {
  it('empty props returns false', () => {
    assert.equal(plugin.hasKeyData(connection, {}), false)
  })

  it('missing selector returns false', () => {
    assert.equal(
      plugin.hasKeyData(connection, {
        privateKey: 'key',
        domain: 'example.com',
      }),
      false,
    )
  })

  it('missing domain returns false', () => {
    assert.equal(
      plugin.hasKeyData(connection, {
        privateKey: 'key',
        selector: 'sel',
      }),
      false,
    )
  })

  it('fully populated props returns true', () => {
    assert.equal(
      plugin.hasKeyData(connection, {
        selector: 'foo',
        domain: 'bar',
        privateKey: 'anything',
      }),
      true,
    )
  })
})

// ─── load_key ─────────────────────────────────────────────────────────────────

describe('load_key', () => {
  it('loads example.com test key from config directory', () => {
    const testKey = path.resolve(
      moduleDir,
      'config',
      'dkim',
      'example.com',
      'private',
    )
    assert.equal(plugin.loadKey(testKey), insecure512bTestKey)
  })
})

// ─── Fixtures for hook tests ──────────────────────────────────────────────────

const rsa1024PrivateKey = fsSync.readFileSync(
  path.join(moduleDir, 'fixtures', 'rsa1024.private.pem'),
  'utf8',
)
const rsa1024PublicKeyDer = crypto
  .createPublicKey(rsa1024PrivateKey)
  .export({ type: 'spki', format: 'der' })
  .toString('base64')

// Build a signed email string using the rsa1024 key.
function buildSignedEmail(headerLines, body) {
  return new Promise((resolve, reject) => {

    const emailStr = `${headerLines.join('\r\n')}\r\n\r\n${body}`
    const header = new message.Header()
    header.parse(headerLines)
    const props = {
      selector: 'testkey',
      domain: 'example.com',
      privateKey: rsa1024PrivateKey,
      headers: ['from'],
    }
    const signer = new DKIMSignStream(props, header, (err, val) => {
      if (err) return reject(err)
      resolve(`DKIM-Signature: ${val}\r\n${emailStr}`)
    })
    signer.write(Buffer.from(emailStr))
    signer.end()
  })
}

// Set up a plugin instance configured for hook tests (sign.enabled=true, 1024-bit key).
// Uses an invalid HARAKA path so get_key_dir falls back to the default key.
function makeSignPlugin() {
  const p = makePlugin('dkim', { register: false })
  p.config.rootPath = path.resolve(moduleDir, 'config')
  delete p.config.overridesPath
  p.register()
  p.privateKey = rsa1024PrivateKey // override 512-bit key with usable key
  p.dkimKeyDir = path.join(moduleDir, 'fixtures') // no domain key dir here → falls back
  return p
}

afterEach(() => {
  mock.restoreAll()
})

// ─── hook_pre_send_trans_email ────────────────────────────────────────────────

describe('hook_pre_send_trans_email', () => {
  it('skips when sign.enabled is false', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.loadDkimIni()
    plugin.cfg.sign.enabled = false
    plugin.hookPreSendTransEmail(() => done(), connection)

}))

  it('skips when transaction is absent', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.loadDkimIni()
    plugin.cfg.sign.enabled = true
    delete connection.transaction
    plugin.hookPreSendTransEmail(() => done(), connection)

}))

  it('skips when already signed', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.loadDkimIni()
    plugin.cfg.sign.enabled = true
    connection.transaction.notes.dkimSigned = true
    plugin.hookPreSendTransEmail(() => done(), connection)

}))

  it('signs the message and adds DKIM-Signature header', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    const plugin = makeSignPlugin()

    const conn = makeConnection({ withTxn: true })
    conn.transaction.mailFrom = new Address('<test@example.com>')
    conn.transaction.header.add('From', 'test@example.com')

    const pass = new PassThrough()
    conn.transaction.messageStream = pass
    pass.write(Buffer.from('From: test@example.com\r\n\r\nHello world\r\n'))
    pass.end()

    plugin.hookPreSendTransEmail(() => {
      const sig = conn.transaction.header.get('DKIM-Signature')
      assert.ok(sig, 'DKIM-Signature header must be present afterAll signing')
      assert.ok(
        conn.transaction.notes.dkimSigned,
        'dkim_signed note must be set',
      )
      done()
    }, conn)

}))

  it('skips when no key data available', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.loadDkimIni()
    plugin.cfg.sign.enabled = true
    plugin.cfg.sign.domain = undefined
    plugin.cfg.sign.selector = undefined
    plugin.privateKey = undefined
    plugin.dkimKeyDir = path.join(moduleDir, 'fixtures')

    connection.transaction.mailFrom = new Address('<test@example.com>')
    plugin.hookPreSendTransEmail(() => {
      const sig = connection.transaction.header.get('DKIM-Signature')
      assert.equal(
        sig,
        '',
        'DKIM-Signature must NOT be added when key is missing',
      )
      done()
    }, connection)

}))
})

// ─── dkim_verify ──────────────────────────────────────────────────────────────

describe('dkim_verify', () => {
  it('skips when verify.enabled is false', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.loadDkimIni()
    plugin.cfg.verify.enabled = false
    plugin.dkimVerify(() => done(), connection)

}))

  it('skips when transaction is absent', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.loadDkimIni()
    plugin.cfg.verify.enabled = true
    delete connection.transaction
    plugin.dkimVerify(() => done(), connection)

}))

  it('returns no/bad signature when email has no DKIM-Signature', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.loadDkimIni()
    plugin.cfg.verify.enabled = true

    const pass = new PassThrough()
    connection.transaction.messageStream = pass

    plugin.dkimVerify((code) => {
      assert.equal(code, CONT, 'next must be called with CONT for no-sig')
      done()
    }, connection)

    pass.end(Buffer.from('From: test@example.com\r\n\r\nHello\r\n'))

}))

  it('verifies a valid DKIM-signed email and produces pass result', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    buildSignedEmail(['From: test@example.com'], 'Hello world\r\n')
      .then((signedEmail) => {
        mock.method(dns.promises, 'resolveTxt', async () => {
          return [[`v=DKIM1; k=rsa; p=${rsa1024PublicKeyDer}`]]
        })

        plugin.loadDkimIni()
        plugin.cfg.verify.enabled = true

        const pass = new PassThrough()
        connection.transaction.messageStream = pass

        plugin.dkimVerify(() => {
          const notes = connection.transaction.notes.dkimResults
          assert.ok(notes, 'dkim_results must be set on transaction notes')
          assert.equal(
            notes[0].result,
            'pass',
            `expected pass, got ${notes[0].result}`,
          )
          done()
        }, connection)

        pass.end(Buffer.from(signedEmail))
      })
      .catch(done)

}))

  it('adds error to results when signature fails', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    // Use a signed email but mock DNS to return a different key → fail
    buildSignedEmail(['From: test@example.com'], 'Hello\r\n')
      .then((signedEmail) => {
        mock.method(dns.promises, 'resolveTxt', async () => {
          // Return a DIFFERENT public key → crypto verify returns false → 'fail'
          const wrongKey = crypto
            .createPublicKey(
              fsSync.readFileSync(
                path.join(moduleDir, 'fixtures', 'rsa1280.private.pem'),
                'utf8',
              ),
            )
            .export({ type: 'spki', format: 'der' })
            .toString('base64')
          return [[`v=DKIM1; k=rsa; p=${wrongKey}`]]
        })

        plugin.loadDkimIni()
        plugin.cfg.verify.enabled = true

        const pass = new PassThrough()
        connection.transaction.messageStream = pass

        plugin.dkimVerify(() => {
          const notes = connection.transaction.notes.dkimResults
          assert.ok(notes)
          assert.equal(notes[0].result, 'fail')
          done()
        }, connection)

        pass.end(Buffer.from(signedEmail))
      })
      .catch(done)

}))

  it('stores pass result in ResultStore', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    buildSignedEmail(['From: test@example.com'], 'Hello\r\n')
      .then((signedEmail) => {
        mock.method(dns.promises, 'resolveTxt', async () => {
          return [[`v=DKIM1; k=rsa; p=${rsa1024PublicKeyDer}`]]
        })

        plugin.loadDkimIni()
        plugin.cfg.verify.enabled = true

        const pass = new PassThrough()
        connection.transaction.messageStream = pass

        plugin.dkimVerify(() => {
          const results = connection.transaction.results.get(plugin)
          assert.ok(results, 'results must be stored')
          assert.ok(results.pass, 'pass domain must be stored')
          done()
        }, connection)

        pass.end(Buffer.from(signedEmail))
      })
      .catch(done)

}))

  // Regression for haraka/message-stream#22.
  it('calls message_stream.unpipe() afterAll verify completes', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.loadDkimIni()
    plugin.cfg.verify.enabled = true

    const pass = new PassThrough()
    let unpipeCalls = 0
    const origUnpipe = pass.unpipe.bind(pass)
    pass.unpipe = (...args) => {
      unpipeCalls++
      return origUnpipe(...args)
    }
    connection.transaction.messageStream = pass

    plugin.dkimVerify(() => {
      assert.ok(unpipeCalls >= 1, 'unpipe() must be called beforeAll next()')
      done()
    }, connection)

    pass.end(Buffer.from('From: test@example.com\r\n\r\nHello\r\n'))

}))
})

// Regression for haraka/message-stream#22.
describe('hook_pre_send_trans_email unpipe', () => {
  it('calls message_stream.unpipe() afterAll signing completes', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    const plugin = makeSignPlugin()
    // Defensive: an earlier test in this file mutates the cached cfg to
    // undefined. Re-assert sign properties so this test stays order-independent.
    plugin.cfg.sign.domain = 'example.com'
    plugin.cfg.sign.selector = 'mail'

    const conn = makeConnection({ withTxn: true })
    conn.transaction.mailFrom = new Address('<test@example.com>')
    conn.transaction.header.add('From', 'test@example.com')

    const pass = new PassThrough()
    let unpipeCalls = 0
    const origUnpipe = pass.unpipe.bind(pass)
    pass.unpipe = (...args) => {
      unpipeCalls++
      return origUnpipe(...args)
    }
    conn.transaction.messageStream = pass
    pass.write(Buffer.from('From: test@example.com\r\n\r\nHello world\r\n'))
    pass.end()

    plugin.hookPreSendTransEmail(() => {
      assert.ok(unpipeCalls >= 1, 'unpipe() must be called beforeAll next()')
      done()
    }, conn)

}))
})
