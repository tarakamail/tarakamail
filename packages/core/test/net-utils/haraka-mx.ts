import { describe, it } from "vitest"
import * as assert from "node:assert"
import nu2 from "../../src/net/index"
import hMx from "../../src/net/haraka-mx"

const makeMx = (value, domain) => new nu2.HarakaMx(value, domain, { resolveBindHelo: false })

describe('HarakaMx', () => {
  describe('fromObject', () => {
    it('accepts an object', () => {
      assert.deepEqual(
        makeMx({
          fromDns: 'example.com',
          exchange: '.',
          priority: 0,
        }),
        { fromDns: 'example.com', exchange: '.', priority: 0 },
      )
    })

    it('sets default priority to 0', () => {
      assert.deepEqual(makeMx({ exchange: '.' }), {
        exchange: '.',
        priority: 0,
      })
    })

    it('if optional domain provided, sets from_dns', () => {
      assert.deepEqual(makeMx({ exchange: '.' }, 'example.com'), {
        fromDns: 'example.com',
        exchange: '.',
        priority: 0,
      })
    })
  })

  describe('fromString', () => {
    it('parses a hostname', () => {
      assert.deepEqual(makeMx('mail.example.com'), {
        exchange: 'mail.example.com',
        priority: 0,
      })
    })

    it('parses a hostname:port', () => {
      assert.deepEqual(makeMx('mail.example.com:25'), {
        exchange: 'mail.example.com',
        port: 25,
        priority: 0,
      })
    })

    it('parses an IPv4', () => {
      assert.deepEqual(makeMx('192.0.2.1'), {
        exchange: '192.0.2.1',
        priority: 0,
      })
    })

    it('parses an IPv4:port', () => {
      assert.deepEqual(makeMx('192.0.2.1:25'), {
        exchange: '192.0.2.1',
        port: 25,
        priority: 0,
      })
    })

    it('parses an IPv6', () => {
      assert.deepEqual(makeMx('2001:db8::1'), {
        exchange: '2001:db8::1',
        priority: 0,
      })
    })

    it('treats an unbracketed IPv6 as the full host', () => {
      // '2001:db8::1:25' is itself a valid IPv6 address; use [..]:port to set a port
      assert.deepEqual(makeMx('2001:db8::1:25'), {
        exchange: '2001:db8::1:25',
        priority: 0,
      })
    })

    it('parses an [IPv6]:port', () => {
      assert.deepEqual(makeMx('[2001:db8::1]:25'), {
        exchange: '2001:db8::1',
        port: 25,
        priority: 0,
      })
    })

    it('parses a hostname with a non-default port', () => {
      assert.deepEqual(makeMx('mail.example.com:80'), {
        exchange: 'mail.example.com',
        port: 80,
        priority: 0,
      })
    })

    it('rejects out-of-range ports', () => {
      assert.deepEqual(makeMx('mail.example.com:0'), {
        exchange: 'mail.example.com:0',
        priority: 0,
      })
      assert.deepEqual(makeMx('mail.example.com:99999'), {
        exchange: 'mail.example.com:99999',
        priority: 0,
      })
    })
  })

  describe('fromUrl', () => {
    it('parses simple URIs', () => {
      assert.deepEqual(makeMx('smtp://192.0.2.2'), {
        exchange: '192.0.2.2',
        priority: 0,
      })

      assert.deepEqual(makeMx('smtp://[2001:db8::1]:25'), {
        exchange: '[2001:db8::1]',
        port: 25,
        priority: 0,
      })
    })

    it('parses more complex URIs', () => {
      assert.deepEqual(makeMx('smtp://authUser:sekretPass@[2001:db8::1]'), {
        exchange: '[2001:db8::1]',
        priority: 0,
        authPass: 'sekretPass',
        authUser: 'authUser',
      })

      assert.deepEqual(makeMx('lmtp://authUser:sekretPass@[2001:db8::1]:25'), {
        exchange: '[2001:db8::1]',
        port: 25,
        priority: 0,
        usingLmtp: true,
        authPass: 'sekretPass',
        authUser: 'authUser',
      })
    })
  })

  const testCases = [
    { in: { exchange: '.' }, url: 'smtp://.', str: 'MX 0 smtp://.' },
    {
      in: {
        fromDns: 'example.com',
        exchange: '.',
        priority: 10,
      },
      url: 'smtp://.',
      str: 'MX 10 smtp://. (via DNS)',
    },
    {
      in: 'smtp://au:ap@192.0.2.3:25',
      url: 'smtp://au:****@192.0.2.3:25',
      str: 'MX 0 smtp://au:****@192.0.2.3:25',
    },
    {
      in: 'smtp://au:ap@192.0.2.3:465',
      url: 'smtp://au:****@192.0.2.3:465',
      str: 'MX 0 smtp://au:****@192.0.2.3:465',
    },
    {
      in: 'smtp://[2001:db8::1]:25',
      url: 'smtp://[2001:db8::1]:25',
      str: 'MX 0 smtp://[2001:db8::1]:25',
    },
    {
      in: { path: '/var/run/sock' },
      url: 'file:///var/run/sock',
      str: 'MX 0 file:///var/run/sock',
    },
  ]

  describe('toUrl', () => {
    for (const c of testCases) {
      it(`${JSON.stringify(c.in)} -> ${c.url}`, () => {
        assert.equal(makeMx(c.in).toUrl(), c.url)
      })
    }
  })

  describe('toString', () => {
    for (const c of testCases) {
      it(`${JSON.stringify(c.in)} -> ${c.str}`, () => {
        assert.equal(makeMx(c.in).toString(), c.str)
      })
    }
  })

  it('is exported from nu', () => {
        assert.equal(typeof nu2.HarakaMx, 'function')
  })

  it('directly loadable', () => {
        assert.equal(typeof hMx, 'function')
  })

  it('constructor passes through an existing HarakaMx instance', () => {
    const a = makeMx({ exchange: 'mx.example.com', priority: 10 })
    const b = makeMx(a)
    assert.equal(a, b)
  })

  it('toUrl wraps IPv6 exchange in brackets', () => {
    const mx = makeMx({ exchange: '2001:db8::1', port: 25 })
    assert.match(mx.toUrl(), /\[2001:db8::1\]/)
  })

  it('toUrl uses lmtp:// when using_lmtp is set', () => {
    const mx = makeMx({
      exchange: 'mx.example.com',
      port: 24,
      usingLmtp: true,
    })
    assert.match(mx.toUrl(), /^lmtp:\/\//)
  })
})
