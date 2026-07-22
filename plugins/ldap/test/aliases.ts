import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'
import { describe, it, beforeEach } from 'vitest'

import { makeConnection } from '@tarakamail/test-fixtures'

import assert from 'node:assert'
import util from 'util'

import constants from '@tarakamail/core/constants'
import ldappool from '../src/pool'
import aliasesPlugin from '../src/aliases'
import { ldapEndpoints } from './ldap-endpoints'



let user, group, plugin, connection

const _setUp = () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
  user = {
    uid: 'user1',
    dn: 'uid=user1,ou=users,dc=example,dc=com',
    password: 'ykaHsOzEZD',
    mail: 'user1@example.com',
  }
  group = {
    dn: 'cn=postmaster,dc=example,dc=com',
    mail: 'postmaster@example.com',
    member: [
      'uid=user1,ou=users,dc=example,dc=com',
      'uid=user2,ou=people,dc=example,dc=com',
      'uid=nonunique,ou=users,dc=example,dc=com',
    ],
  }
  plugin = aliasesPlugin
  connection = makeConnection()
  connection.transaction = {}
  connection.server = {
    notes: {
      ldappool: new ldappool.LdapPool({
        main: {
          server: [ldapEndpoints.ldapUrl],
          binddn: user.dn,
          bindpw: user.password,
          basedn: 'dc=example,dc=com',
        },
      }),
    },
  }
  connection.server.notes.ldappool.config.aliases = {
    subattribute: 'mailLocalAddress',
    attribute: 'member',
    searchfilter: '(&(objectclass=groupOfNames)(mailLocalAddress=%a))',
  }
  done()

})

describe('_get_alias', () => {
  beforeEach(_setUp)

  it('ok with test group', async () => {
    connection.server.notes.ldappool.config.aliases.attributeIsDn = true
    const result = await plugin._getAlias(group.mail, connection)
    assert.deepStrictEqual(
      ['nonunique1@example.com', 'user1@example.com', 'user2@example.com'],
      result.sort(),
    )
  })

  it('ok with forwarding user', async () => {
    connection.server.notes.ldappool.config.aliases.searchfilter =
      '(&(objectclass=*)(mailLocalAddress=%a))'
    connection.server.notes.ldappool.config.aliases.attribute = 'mailRoutingAddress'
    const result = await plugin._getAlias('forwarder@example.com', connection)
    assert.equal('user2@example.com', result[0])
  })

  it('ok with resolve-by-dn', async () => {
    connection.server.notes.ldappool.config.aliases.attributeIsDn = true
    const expected = ['user1@example.com', 'user2@example.com', 'nonunique1@example.com']
    expected.sort()
    const result = await plugin._getAlias('postmaster@example.com', connection)
    result.sort()
    assert.equal(util.inspect(expected), util.inspect(result))
  })

  it('empty result with invalid mail', async () => {
    const result = await plugin._getAlias('invalid@email', connection)
    assert.deepStrictEqual([], result)
  })
})

describe('_get_search_conf_alias', () => {
  beforeEach(_setUp)

  it('get defaults', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    const pool = connection.server.notes.ldappool
    pool.config.aliases.searchfilter = undefined
    pool.config.aliases.attribute = undefined
    const opts = plugin._getSearchConfAlias('testMail', connection)
    assert.equal(opts.basedn, pool.config.basedn)
    assert.equal(opts.filter, '(&(objectclass=*)(mail=testMail)(mailForwardAddress=*))')
    assert.equal(opts.scope, pool.config.scope)
    assert.equal(opts.attributes.toString(), ['mailForwardingAddress'].toString())
    done()

}))

  it('get userdef', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    const pool = connection.server.notes.ldappool
    pool.config.aliases.basedn = 'hop around as you like'
    pool.config.aliases.searchfilter = '(&(objectclass=posixAccount)(mail=%a))'
    pool.config.aliases.scope = 'one two three'
    const opts = plugin._getSearchConfAlias('testMail', connection)
    assert.equal(opts.basedn, 'hop around as you like')
    assert.equal(opts.filter, '(&(objectclass=posixAccount)(mail=testMail))')
    assert.equal(opts.scope, 'one two three')
    assert.equal(opts.attributes.toString(), ['member'].toString())
    done()

}))

  it('escapes %a substitutions per RFC 4515', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    const pool = connection.server.notes.ldappool
    pool.config.aliases.searchfilter = undefined
    const opts = plugin._getSearchConfAlias('*)(mail=*', connection)
    assert.equal(
      opts.filter,
      '(&(objectclass=*)(mail=\\2a\\29\\28mail=\\2a)(mailForwardAddress=*))',
    )
    done()

}))
})

describe('_resolve_dn_to_alias', () => {
  beforeEach(_setUp)

  it('ok one', async () => {
    const result = await plugin._resolveDnToAlias([user.dn], connection)
    assert.equal(user.mail, result)
  })

  it('ok multiple', async () => {
    const result = await plugin._resolveDnToAlias(group.member, connection)
    result.sort()
    assert.equal('nonunique1@example.com', result[0])
    assert.equal('user1@example.com', result[1])
    assert.equal('user2@example.com', result[2])
  })

  it('empty array when unknown dn', async () => {
    const result = await plugin._resolveDnToAlias(['uid=unknown,dc=wherever,dc=com'], connection)
    assert.equal(0, result.length)
  })
})

describe('aliases', () => {
  beforeEach(_setUp)

  it('ignore if invalid call / no rcpt', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    function noParams(result) {
      assert.equal(undefined, result)
      plugin.aliases(noRcpt, connection, [])
    }
    function noRcpt(result) {
      assert.equal(undefined, result)
      plugin.aliases(noRcptAddress, connection, [{}])
    }
    function noRcptAddress(result) {
      assert.equal(undefined, result)
      done()
    }
    plugin.aliases(noParams, connection)

}))

  it('DENYSOFT if LDAP not usable', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    connection.server.notes.ldappool.config.aliases.searchfilter =
      '(&(objectclass=posixAccount)(mail=%a'
    plugin.aliases(
      function (result) {
        assert.equal(constants.denysoft, result)
        done()
      },
      connection,
      [{ address: user.mail }],
    )

}))
  it('next if no results', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    function next(result) {
      assert.equal(undefined, result)
      done()
    }
    plugin.aliases(next, connection, [{ address: 'unknown@mail' }])

}))
  it('resolve group members', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    connection.transaction = { rcptTo: [group.mail] }
    connection.server.notes.ldappool.config.aliases.attributeIsDn = true
    const expected = ['<user1@example.com>', '<user2@example.com>', '<nonunique1@example.com>']
    expected.sort()
    function next(result) {
      assert.equal(undefined, result)
      connection.transaction.rcptTo.sort()
      assert.equal(expected.toString(), connection.transaction.rcptTo.toString())
      done()
    }
    plugin.aliases(next, connection, [{ address: group.mail }])

}))
  it('do not change non-aliased user', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    connection.transaction = { rcptTo: ['still the same'] }
    function next(result) {
      assert.equal(undefined, result)
      assert.equal('still the same', connection.transaction.rcptTo.toString())
      done()
    }
    plugin.aliases(next, connection, [{ address: user.mail }])

}))
  it('resolve forwarding user', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    connection.transaction = { rcptTo: ['forwarder@example.com'] }
    connection.server.notes.ldappool.config.aliases.searchfilter =
      '(&(objectclass=*)(mailLocalAddress=%a))'
    connection.server.notes.ldappool.config.aliases.attribute = 'mailRoutingAddress'
    function next(result) {
      assert.equal(undefined, result)
      assert.equal('<user2@example.com>', connection.transaction.rcptTo.toString())
      done()
    }
    plugin.aliases(next, connection, [{ address: 'forwarder@example.com' }])

}))
})
