import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'
const moduleDir = fileURLToPath(new URL('.', import.meta.url))
import { fileURLToPath } from 'node:url'
import { afterAll, afterEach, beforeAll, beforeEach, describe, it } from 'vitest'

import { Address } from '@tarakamail/core/address'
import { createRedisTestServer, makeConnection, makePlugin } from '@tarakamail/test-fixtures'

import assert from 'node:assert'

const hmail = {
  todo: {
    queueTime: 1402091363826,
    domain: 'example.com',
    rcptTo: [new Address('matt@example.com')],
    mailFrom: new Address('<>'),
    notes: {
      authenticationResults: ['spf=pass smtp.mailfrom=example.net'],
      spfMailResult: 'Pass',
      localSender: true,
    },
    uuid: 'DFB28F2B-CC21-438B-864D-934E6860AB61.1',
  },
}

let server, plugin, connection
let redisServer

beforeAll(async () => {
  redisServer = await createRedisTestServer()
})
afterAll(async () => redisServer?.close())

const fileSetup = () => {
  server = {}
  plugin = makePlugin('index', { configDir: moduleDir })
  connection = makeConnection({ withTxn: true })
}

const redisSetup = async () => {
  server = { notes: {} }

  plugin = makePlugin('index')
  plugin.cfg.redis.database = 13
  plugin.cfg.redis.socket = { host: redisServer.host, port: redisServer.port }

  connection = makeConnection({ withTxn: true })

  if (plugin.redisCfg.opts === undefined) plugin.redisCfg.opts = {}
  plugin.redisCfg.opts.retryStrategy = function () {
    return
  }

  await new Promise((resolve) => plugin.initRedisPlugin(resolve, server))
  await plugin.db.flushDb()
}

describe('haraka-plugin-recipient-routes', () => {
  describe('rcpt file', () => {
    beforeEach(fileSetup)

    it('miss returns undefined on null', async () => {
      await new Promise((resolve) => {
        plugin.rcpt(
          function (rc, msg) {
            assert.equal(rc, undefined)
            assert.equal(msg, undefined)
            resolve()
          },
          connection,
          [new Address('<miss@example.com>')],
        )
      })
    })

    it('hit returns OK', async () => {
      await new Promise((resolve) => {
        plugin.rcpt(
          function (rc, msg) {
            assert.equal(rc, OK)
            assert.equal(msg, undefined)
            resolve()
          },
          connection,
          [new Address('<matt@example.com>')],
        )
      })
    })

    it('missing domain', () => {
      try {
        plugin.rcpt(
          function () {
            assert.ok(false)
          },
          connection,
          [new Address('<matt>')],
        )
      } catch (ignore) {
        // console.error(ignore)
        // an error is expected
      }
    })

    it('lowers mixed case routes', () => {
      assert.deepEqual(plugin.routeList, {
        'bad@example.com': '127.0.0.1:26',
        'matt@example.com': '192.168.76.66',
        'mixed@example.com': '172.16.1.1',
      })
    })
  })

  describe('rcpt redis', () => {
    beforeEach(redisSetup)

    afterEach(async () => {
      await plugin.db.flushDb()
      await plugin.db.quit()
    })

    it('miss returns undefined on null', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
      const addr = new Address('<matt@example.com>')
      plugin.redisPing().then((v) => {
        if (!v) {
          console.error('ERROR: no redis available!')
          return done()
        }

        plugin.deleteRoute(addr.address)
        plugin.rcpt(
          (rc, msg) => {
            assert.equal(rc, undefined)
            assert.equal(msg, undefined)
            done()
          },
          connection,
          [addr],
        )
      })

}))

    it('hit returns OK', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
      plugin.redisPing().then((v) => {
        if (!v) return done()

        const addr = new Address('<matt@example.com>')
        plugin.insertRoute(addr.address, '192.168.2.1')
        plugin.rcpt(
          (rc, msg) => {
            assert.equal(rc, OK)
            assert.equal(msg, undefined)
            done()
          },
          connection,
          [addr],
        )
      })

}))
  })

  describe('get_mx file', () => {
    beforeEach(fileSetup)

    it('email address file hit', async () => {
      plugin.routeList = { 'matt@example.com': '192.168.1.1' }
      const addr = new Address('<matt@example.com>')
      await new Promise((resolve) => {
        plugin.getMx(
          (rc, mx) => {
            assert.equal(rc, OK)
            assert.equal(mx, '192.168.1.1')
            resolve()
          },
          hmail,
          addr.host,
        )
      })
    })

    it('email domain file hit', async () => {
      plugin.routeList = { 'example.com': '192.168.1.2' }
      const addr = new Address('<matt@example.com>')
      await new Promise((resolve) => {
        plugin.getMx(
          (rc, mx) => {
            assert.equal(rc, OK)
            assert.equal(mx, '192.168.1.2')
            resolve()
          },
          hmail,
          addr.host,
        )
      })
    })

    it('address preferred file', async () => {
      plugin.routeList = {
        'matt@example.com': '192.168.1.1',
        'example.com': '192.168.1.2',
      }
      const addr = new Address('<matt@example.com>')
      await new Promise((resolve) => {
        plugin.getMx(
          (rc, mx) => {
            assert.equal(rc, OK)
            assert.equal(mx, '192.168.1.1')
            resolve()
          },
          hmail,
          addr.host,
        )
      })
    })
  })

  describe('get_mx redis', () => {
    beforeEach(redisSetup)

    afterEach(async () => {
      await plugin.db.flushDb()
      await plugin.db.quit()
    })

    it('email address redis hit', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
      plugin.redisPing().then((v) => {
        if (!v) return done()

        const addr = new Address('<matt@example.com>')
        plugin.insertRoute('matt@example.com', '192.168.2.1')
        plugin.getMx(
          (rc, mx) => {
            assert.equal(rc, OK)
            assert.equal(mx, '192.168.2.1')
            plugin.deleteRoute(addr.address)
            done()
          },
          hmail,
          addr.host,
        )
      })

}))

    it('email domain redis hit', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
      plugin.redisPing().then((v) => {
        if (!v) return done()

        const addr = new Address('<matt@example.com>')
        plugin.insertRoute(addr.address, '192.168.2.2')
        plugin.getMx(
          (rc, mx) => {
            assert.equal(rc, OK)
            assert.equal(mx, '192.168.2.2')
            plugin.deleteRoute(addr.address)
            done()
          },
          hmail,
          addr.host,
        )
      })

}))

    it('address preferred redis', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
      plugin.redisPing().then((v) => {
        if (!v) return done()

        plugin.insertRoute('matt@example.com', '192.168.2.1')
        plugin.insertRoute('example.com', '192.168.2.2')
        const addr = new Address('<matt@example.com>')

        plugin.getMx(
          (rc, mx) => {
            assert.equal(rc, OK)
            assert.equal(mx, '192.168.2.1')
            plugin.deleteRoute('matt@example.com')
            plugin.deleteRoute('example.com')
            done()
          },
          hmail,
          addr.host,
        )
      })

}))
  })
})
