import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/constants'
import { describe, it, beforeEach } from 'vitest'

import { makeConnection, makePlugin } from '@tarakamail/test-fixtures'
import assert from 'node:assert/strict'

const testState = {}

const _set_up = () => {
  testState.plugin = makePlugin('relay', { register: false })
  testState.plugin.cfg = {}
  testState.connection = makeConnection()
}

describe('relay', () => {
  describe('plugin', () => {
    beforeEach(_set_up)

    it('should have register function', () => {
      assert.ok(testState.plugin)
      assert.equal('function', typeof testState.plugin.register)
    })

    it('register function should call register_hook()', () => {
      testState.plugin.register()
      assert.ok(testState.plugin.hooks.connect)
    })
  })

  describe('load_config_files', () => {
    beforeEach(_set_up)

    it('relay.ini', () => {
      testState.plugin.load_relay_ini()
      assert.ok(typeof testState.plugin.cfg === 'object')
      assert.ok(testState.plugin.cfg)
      assert.ok(testState.plugin.cfg.relay)
    })

    it('relay_dest_domains.ini', () => {
      testState.plugin.load_dest_domains()
      assert.ok(typeof testState.plugin.dest === 'object')
    })
  })

  describe('load_acls', () => {
    beforeEach(_set_up)

    it('strips inline comments from entries', () => {
      testState.plugin.config.get = (name) => {
        if (name === 'relay_acl_allow')
          return ['8.8.8.8/32 # my machine', '10.0.0.0/8']
        return []
      }
      testState.plugin.load_acls()
      assert.deepEqual(testState.plugin.acl_allow, ['8.8.8.8/32', '10.0.0.0/8'])
    })

    it('removes entries that become empty afterAll comment stripping', () => {
      testState.plugin.config.get = (name) => {
        if (name === 'relay_acl_allow')
          return ['# whole line comment', '127.0.0.1/32']
        return []
      }
      testState.plugin.load_acls()
      assert.deepEqual(testState.plugin.acl_allow, ['127.0.0.1/32'])
    })

    it('removes entries with invalid IP addresses', () => {
      testState.plugin.config.get = (name) => {
        if (name === 'relay_acl_allow') return ['not-an-ip/32', '127.0.0.1/32']
        return []
      }
      testState.plugin.load_acls()
      assert.deepEqual(testState.plugin.acl_allow, ['127.0.0.1/32'])
    })

    it('appends /32 for bare IPv4 entries missing a mask', () => {
      testState.plugin.config.get = (name) => {
        if (name === 'relay_acl_allow') return ['192.168.1.1']
        return []
      }
      testState.plugin.load_acls()
      assert.deepEqual(testState.plugin.acl_allow, ['192.168.1.1/32'])
    })

    it('security: comment-tainted entry does not open relay for all IPs', () => {
      // Regression for issue #1: "8.8.8.8/32 # comment" must NOT match arbitrary IPs
      testState.plugin.config.get = (name) => {
        if (name === 'relay_acl_allow') return ['8.8.8.8/32 # my machine']
        return []
      }
      testState.plugin.load_acls()
      testState.connection.remote.ip = '13.37.42.42'
      assert.equal(false, testState.plugin.is_acl_allowed(testState.connection))
    })
  })

  describe('is_acl_allowed', () => {
    beforeEach(_set_up)

    it('bare IP', () => {
      testState.plugin.acl_allow = ['127.0.0.6']
      testState.connection.remote.ip = '127.0.0.6'
      assert.equal(true, testState.plugin.is_acl_allowed(testState.connection))
      testState.connection.remote.ip = '127.0.0.5'
      assert.equal(false, testState.plugin.is_acl_allowed(testState.connection))
      testState.connection.remote.ip = '127.0.1.5'
      assert.equal(false, testState.plugin.is_acl_allowed(testState.connection))
    })

    it('netmask', () => {
      testState.plugin.acl_allow = ['127.0.0.6/24']
      testState.connection.remote.ip = '127.0.0.6'
      assert.equal(true, testState.plugin.is_acl_allowed(testState.connection))
      testState.connection.remote.ip = '127.0.0.5'
      assert.equal(true, testState.plugin.is_acl_allowed(testState.connection))
      testState.connection.remote.ip = '127.0.1.5'
      assert.equal(false, testState.plugin.is_acl_allowed(testState.connection))
    })

    it('mixed (ipv4 & ipv6 (Issue #428))', () => {
      testState.connection.remote.ip = '2607:f060:b008:feed::2'
      assert.equal(false, testState.plugin.is_acl_allowed(testState.connection))

      testState.plugin.acl_allow = ['2607:f060:b008:feed::2/64']
      testState.connection.remote.ip = '2607:f060:b008:feed::2'
      assert.equal(true, testState.plugin.is_acl_allowed(testState.connection))

      testState.plugin.acl_allow = ['127.0.0.6/24']
      testState.connection.remote.ip = '2607:f060:b008:feed::2'
      assert.equal(false, testState.plugin.is_acl_allowed(testState.connection))
    })
  })

  describe('acl', () => {
    beforeEach(() => {
      testState.plugin = makePlugin('relay', { register: false })
      testState.plugin.cfg = { relay: { dest_domains: true } }
      testState.connection = makeConnection()
    })

    it('relay.acl=false', async () => {
      testState.plugin.cfg.relay.acl = false
      testState.plugin.acl(() => {}, testState.connection)
      await new Promise((resolve) => {
        testState.plugin.pass_relaying((rc) => {
          assert.equal(undefined, rc)
          resolve()
        }, testState.connection)
      })
    })

    it('relay.acl=true, miss', async () => {
      testState.plugin.cfg.relay.acl = true
      testState.plugin.acl(() => {}, testState.connection)
      await new Promise((resolve) => {
        testState.plugin.pass_relaying((rc) => {
          assert.equal(undefined, rc)
          assert.equal(false, testState.connection.relaying)
          resolve()
        }, testState.connection)
      })
    })

    it('relay.acl=true, hit', async () => {
      testState.plugin.cfg.relay.acl = true
      testState.connection.remote.ip = '1.1.1.1'
      testState.plugin.acl_allow = ['1.1.1.1/32']
      testState.plugin.acl(() => {}, testState.connection)
      await new Promise((resolve) => {
        testState.plugin.pass_relaying((rc) => {
          assert.equal(OK, rc)
          assert.equal(true, testState.connection.relaying)
          resolve()
        }, testState.connection)
      })
    })

    it('relay.acl=true, hit, missing mask', async () => {
      testState.plugin.cfg.relay.acl = true
      testState.connection.remote.ip = '1.1.1.1'
      testState.plugin.acl_allow = ['1.1.1.1']
      testState.plugin.acl(() => {}, testState.connection)
      await new Promise((resolve) => {
        testState.plugin.pass_relaying((rc) => {
          assert.equal(OK, rc)
          assert.equal(true, testState.connection.relaying)
          resolve()
        }, testState.connection)
      })
    })

    it('relay.acl=true, hit, net', async () => {
      testState.plugin.cfg.relay.acl = true
      testState.connection.remote.ip = '1.1.1.1'
      testState.plugin.acl_allow = ['1.1.1.1/24']
      testState.plugin.acl(() => {}, testState.connection)
      await new Promise((resolve) => {
        testState.plugin.pass_relaying((rc) => {
          assert.equal(OK, rc)
          assert.equal(true, testState.connection.relaying)
          resolve()
        }, testState.connection)
      })
    })
  })

  describe('dest_domains', () => {
    beforeEach(() => {
      testState.plugin = makePlugin('relay', { register: false })
      testState.plugin.cfg = { relay: { dest_domains: true } }

      testState.connection = makeConnection({ withTxn: true })
    })

    it('relay.dest_domains=false', async () => {
      testState.plugin.cfg.relay.dest_domains = false
      await new Promise((resolve) => {
        testState.plugin.dest_domains(
          (rc) => {
            assert.equal(undefined, rc)
            resolve()
          },
          testState.connection,
          [{ host: 'foo' }],
        )
      })
    })

    it('relaying', async () => {
      testState.connection.relaying = true
      await new Promise((resolve) => {
        testState.plugin.dest_domains(
          (rc) => {
            assert.equal(undefined, rc)
            assert.equal(
              1,
              testState.connection.transaction.results.get('relay').skip.length,
            )
            resolve()
          },
          testState.connection,
          [{ host: 'foo' }],
        )
      })
    })

    it('no config', async () => {
      await new Promise((resolve) => {
        testState.plugin.dest_domains(
          (rc) => {
            assert.equal(undefined, rc)
            assert.equal(
              1,
              testState.connection.transaction.results.get('relay').err.length,
            )
            resolve()
          },
          testState.connection,
          [{ host: 'foo' }],
        )
      })
    })

    it('action=undef', async () => {
      testState.plugin.dest = { domains: { foo: '{"action":"dunno"}' } }
      await new Promise((resolve) => {
        testState.plugin.dest_domains(
          (rc) => {
            assert.equal(DENY, rc)
            assert.equal(
              1,
              testState.connection.transaction.results.get('relay').fail.length,
            )
            resolve()
          },
          testState.connection,
          [{ host: 'foo' }],
        )
      })
    })

    it('action=deny', async () => {
      testState.plugin.dest = { domains: { foo: '{"action":"deny"}' } }
      await new Promise((resolve) => {
        testState.plugin.dest_domains(
          (rc) => {
            assert.equal(DENY, rc)
            assert.equal(
              1,
              testState.connection.transaction.results.get('relay').fail.length,
            )
            resolve()
          },
          testState.connection,
          [{ host: 'foo' }],
        )
      })
    })

    it('action=continue', async () => {
      testState.plugin.dest = { domains: { foo: '{"action":"continue"}' } }
      await new Promise((resolve) => {
        testState.plugin.dest_domains(
          (rc) => {
            assert.equal(CONT, rc)
            assert.equal(
              1,
              testState.connection.transaction.results.get('relay').pass.length,
            )
            resolve()
          },
          testState.connection,
          [{ host: 'foo' }],
        )
      })
    })

    it('action=accept', async () => {
      testState.plugin.dest = { domains: { foo: '{"action":"continue"}' } }
      await new Promise((resolve) => {
        testState.plugin.dest_domains(
          (rc) => {
            assert.equal(CONT, rc)
            assert.equal(
              1,
              testState.connection.transaction.results.get('relay').pass.length,
            )
            resolve()
          },
          testState.connection,
          [{ host: 'foo' }],
        )
      })
    })
  })

  describe('force_routing', () => {
    beforeEach(() => {
      testState.plugin = makePlugin('relay', { register: false })
      testState.plugin.cfg = { relay: { force_routing: true } }
      testState.plugin.dest = {}

      testState.connection = makeConnection({ withTxn: true })
    })

    it('relay.force_routing=false', async () => {
      testState.plugin.cfg.relay.force_routing = false
      await new Promise((resolve) => {
        testState.plugin.force_routing(
          (rc) => {
            assert.equal(undefined, rc)
            resolve()
          },
          testState.connection,
          'foo',
        )
      })
    })

    it('dest_domains empty', async () => {
      await new Promise((resolve) => {
        testState.plugin.force_routing(
          (rc) => {
            assert.equal(undefined, rc)
            resolve()
          },
          testState.connection,
          'foo',
        )
      })
    })

    it('dest_domains, no route', async () => {
      testState.plugin.dest = { domains: { foo: '{"action":"blah blah"}' } }
      await new Promise((resolve) => {
        testState.plugin.force_routing(
          (rc, nexthop) => {
            assert.equal(undefined, rc)
            assert.equal(undefined, nexthop)
            resolve()
          },
          testState.connection,
          'foo',
        )
      })
    })

    it('dest_domains, route', async () => {
      testState.plugin.dest = {
        domains: { foo: '{"action":"blah blah","nexthop":"other-server"}' },
      }
      await new Promise((resolve) => {
        testState.plugin.force_routing(
          (rc, nexthop) => {
            assert.equal(OK, rc)
            assert.equal('other-server', nexthop)
            resolve()
          },
          testState.connection,
          'foo',
        )
      })
    })

    it('dest-domains, any', async () => {
      testState.plugin.dest = {
        domains: {
          foo: '{"action":"blah blah","nexthop":"other-server"}',
          any: '{"action":"blah blah","nexthop":"any-server"}',
        },
      }
      await new Promise((resolve) => {
        testState.plugin.force_routing(
          (rc, nexthop) => {
            assert.equal(OK, rc)
            assert.equal('any-server', nexthop)
            resolve()
          },
          testState.connection,
          'not',
        )
      })
    })
  })

  describe('all', () => {
    beforeEach(_set_up)

    it('register_hook() should register available function', () => {
      assert.ok(testState.plugin.all)
      assert.equal('function', typeof testState.plugin.all)
      testState.plugin.register()
      testState.plugin.cfg.relay.all = true
      testState.plugin.register_hook('rcpt', 'all') // register() doesn't b/c config is disabled
      assert.equal(testState.plugin.hooks.rcpt[0], 'all')
    })

    it('all hook always returns OK', async () => {
      testState.plugin.cfg.relay = { all: true }
      await new Promise((resolve) => {
        testState.plugin.all(
          (action) => {
            assert.equal(action, OK)
            resolve()
          },
          testState.connection,
          ['foo@bar.com'],
        )
      })
    })

    it('all hook always sets connection.relaying to true', async () => {
      testState.plugin.cfg.relay = { all: true }
      await new Promise((resolve) => {
        testState.plugin.all(
          () => {
            assert.equal(testState.connection.relaying, true)
            resolve()
          },
          testState.connection,
          ['foo@bar.com'],
        )
      })
    })
  })
})
