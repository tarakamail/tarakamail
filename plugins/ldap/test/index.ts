import { describe, it, beforeEach } from 'vitest'

import { makeConnection, makePlugin } from '@tarakamail/test-fixtures'
import { Address } from '@tarakamail/core/address'

import assert from 'node:assert'

import constants from '@tarakamail/core/constants'
import pool from '../src/pool'
import { ldapEndpoints } from './ldap-endpoints'

const btoa = (value) => Buffer.from(value, 'binary').toString('base64')

const testState = {}



let user, plugin, server, cfg, connection

function _setUp() {
  user = {
    uid: 'user1',
    dn: 'uid=user1,ou=users,dc=example,dc=com',
    password: 'ykaHsOzEZD',
    mail: 'user1@example.com',
  }
  plugin = makePlugin('ldap', { register: false })
  plugin.inherits = () => {}
  server = { notes: {} }
  cfg = {
    main: {
      binddn: user.dn,
      bindpw: user.password,
      basedn: 'dc=example,dc=com',
    },
  }
  connection = makeConnection()
  connection.server = {
    notes: {
      ldappool: new pool.LdapPool({
        main: {
          server: [ldapEndpoints.ldapUrl],
          binddn: user.dn,
          bindpw: user.password,
          basedn: 'dc=example,dc=com',
        },
      }),
    },
  }
}

describe('handle_authn', () => {
  beforeEach(_setUp)

  it('ok with test user and PLAIN', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    connection.server.notes.ldappool.config.authn = {}
    connection.notes.allowedAuthMethods = ['PLAIN', 'LOGIN']
    connection.notes.authenticating = true
    connection.notes.authMethod = 'PLAIN'
    plugin.authPlain = function (result) {
      assert.ok(true)
      done()
    }
    const params = [btoa(`discard\0${user.uid}\0${user.password}`)]
    plugin.handleAuthn(function () {}, connection, params)

}))

  it('ok with test user and LOGIN', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    connection.server.notes.ldappool.config.authn = {}
    connection.notes.allowedAuthMethods = ['PLAIN', 'LOGIN']
    connection.notes.authenticating = true
    connection.notes.authMethod = 'LOGIN'
    plugin.authLogin = function () {
      assert.ok(true)
      done()
    }
    const params = [btoa(`discard\0${user.uid}\0${user.password}`)]
    plugin.handleAuthn(function () {}, connection, params)

}))

  it('ignore without connection.notes.authenticating', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    connection.server.notes.ldappool.config.authn = {}
    plugin.handleAuthn(
      function () {
        assert.ok(true)
        done()
      },
      connection,
      [''],
    )

}))

  it('ignore with unknown AUTH', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    connection.server.notes.ldappool.config.authn = {}
    connection.notes.allowedAuthMethods = ['PLAIN', 'LOGIN']
    connection.notes.authenticating = true
    connection.notes.authMethod = 'OPENSESAME'
    plugin.handleAuthn(
      function () {
        assert.ok(true)
        done()
      },
      connection,
      [''],
    )

}))

  it('next if ldappool.config.authn is not set', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.handleAuthn(
      function () {
        assert.ok(true)
        done()
      },
      connection,
      [''],
    )

}))
})

describe('hook_capabilities', () => {
  beforeEach(_setUp)

  it('no tls no auth', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    const cb = function (rc, msg) {
      assert.ok(connection.capabilities.length === 0)
      done()
    }
    connection.usingTls = false
    connection.capabilities = []
    plugin.hookCapabilities(cb, connection)

}))

  it('tls ante portas, ready for auth login', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    const cb = function (rc, msg) {
      assert.ok(connection.notes.allowedAuthMethods.length === 2)
      assert.ok(connection.notes.allowedAuthMethods[0] === 'PLAIN')
      assert.ok(connection.notes.allowedAuthMethods[1] === 'LOGIN')
      assert.ok(connection.capabilities[0] === 'AUTH PLAIN LOGIN')
      done()
    }
    connection.usingTls = true
    connection.capabilities = []
    plugin.hookCapabilities(cb, connection)

}))
})

describe('check_plain_passwd', () => {
  beforeEach(_setUp)

  it('basic functionality: valid login ok', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin._initLdappool(() => {
      connection.server.notes.ldappool.config.authn = {}
      plugin.checkPlainPasswd(connection, user.uid, user.password, (result) => {
        assert.equal(true, result)
        done()
      })
    }, server)

}))

  it('basic functionality: invalid login fails', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin._initLdappool(() => {
      connection.server.notes.ldappool.config.authn = {}
      plugin.checkPlainPasswd(connection, user.uid, 'invalid', (result2) => {
        assert.equal(false, result2)
        done()
      })
    }, server)

}))
})

describe('aliases', () => {
  beforeEach(_setUp)

  it('basic functionality: resolve forwarding user', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    connection.transaction = { rcptTo: ['forwarder@example.com'] }
    connection.server.notes.ldappool.config.aliases = {}
    connection.server.notes.ldappool.config.aliases.searchfilter =
      '(&(objectclass=*)(mailLocalAddress=%a))'
    connection.server.notes.ldappool.config.aliases.attribute = 'mailRoutingAddress'
    plugin.aliases(
      function (result) {
        assert.equal(undefined, result)
        assert.equal('<user2@example.com>', connection.transaction.rcptTo.toString())
        done()
      },
      connection,
      [{ address: 'forwarder@example.com' }],
    )

}))

  it('next if ldappool.config.aliases is not set', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.aliases(
      function () {
        assert.ok(true)
        done()
      },
      connection,
      [],
    )

}))
})

describe('check_rcpt', () => {
  beforeEach(_setUp)

  it('basic functionality: lookup recipient', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    connection.server.notes.ldappool.config.rcptTo = {
      searchfilter: '(&(objectclass=*)(mailLocalAddress=%a))',
    }
    plugin.checkRcpt(
      function (err) {
        assert.equal(constants.ok, err)
        done()
      },
      connection,
      [{ address: 'user1@example.com' }],
    )

}))

  it('next if ldappool.config.rcpt_to is not set', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.checkRcpt(
      function () {
        assert.ok(true)
        done()
      },
      connection,
      [],
    )

}))
})

describe('check_authz', () => {
  beforeEach(_setUp)

  it('basic functionality: matching address', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    connection.server.notes.ldappool.config.authz = {
      searchfilter: '(&(objectclass=*)(uid=%u)(mailLocalAddress=%a))',
    }
    connection.notes = { authUser: 'user1' }
    plugin.checkAuthz(
      function (err) {
        assert.ifError(err)
        done()
      },
      connection,
      [new Address('<user1@example.com>')],
    )

}))

  it('next if ldappool.config.authz is not set', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.checkAuthz(
      function () {
        assert.ok(true)
        done()
      },
      connection,
      [],
    )

}))
})

describe('register', () => {
  beforeEach(_setUp)

  it('register sets master and child hooks to register pool', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    assert.deepEqual(plugin.hooks, {})
    plugin.register()
    assert.deepEqual(plugin.hooks, {
      init_master: ['_init_ldappool'],
      init_child: ['_init_ldappool'],
      rcpt: ['aliases', 'check_rcpt'],
      mail: ['check_authz'],
      unrecognized_command: ['handle_authn'],
    })
    done()

}))
})

describe('_load_ldap_ini', () => {
  beforeEach(_setUp)

  it('check if values get loaded and set', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin._initLdappool(() => {
      plugin._loadLdapIni()
      assert.equal('uid=user1,ou=users,dc=example,dc=com', server.notes.ldappool.config.binddn)
      assert.equal('REPLACE_ME', server.notes.ldappool.config.bindpw)
      assert.equal('example.com', server.notes.ldappool.config.basedn)
      assert.equal('base', server.notes.ldappool.config.scope)
    }, server)
    done()

}))

  it('set _tmp_pool_config if pool is not available', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    assert.equal(undefined, plugin._tmpPoolConfig)
    plugin._loadLdapIni()
    const conf = plugin._tmpPoolConfig.main
    assert.equal('uid=user1,ou=users,dc=example,dc=com', conf.binddn)
    assert.equal('REPLACE_ME', conf.bindpw)
    assert.equal('example.com', conf.basedn)
    assert.equal('base', conf.scope)
    done()

}))
})

describe('_init_ldappool', () => {
  beforeEach(_setUp)

  it('check if testState.server.notes.ldappool is set correctly', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin._initLdappool(() => {
      assert.equal(true, server.notes.ldappool instanceof pool.LdapPool)
      assert.equal(true, plugin._pool instanceof pool.LdapPool)
      done()
    }, server)

}))

  it('test proper _tmp_pool_config handling', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin._loadLdapIni()
    plugin._initLdappool(() => {
      const conf = plugin._pool.config
      assert.equal('uid=user1,ou=users,dc=example,dc=com', conf.binddn)
      assert.equal('REPLACE_ME', conf.bindpw)
      assert.equal('example.com', conf.basedn)
      done()
    }, server)

}))
})

describe.skip('shutdown', () => {
  beforeEach(_setUp)

  it('make sure ldappool gets closed', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin._initLdappool(() => {
      server.notes.ldappool.get((err, client) => {
        plugin.shutdown(() => {
          assert.equal(true, client.unbound)
          done()
        })
      })
    }, server)

}))
})
