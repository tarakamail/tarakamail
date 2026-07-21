import { describe, it, beforeEach } from 'vitest'

import { makeConnection } from '@tarakamail/test-fixtures'
import { Address } from '@tarakamail/email-address'

import assert from 'node:assert'

import constants from '@tarakamail/constants'
import ldappool from '../src/lib/pool'
import authz from '../src/lib/authz'
import { ldapAvailable } from './ldap-available'

const ldapDescribe = ldapAvailable ? describe : describe.skip


let user, plugin, connection

const _set_up = () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
  user = {
    uid: 'user1',
    dn: 'uid=user1,ou=users,dc=example,dc=com',
    password: 'ykaHsOzEZD',
    mail: 'user1@example.com',
  }
  plugin = authz
  connection = makeConnection()
  connection.server = {
    notes: {
      ldappool: new ldappool.LdapPool({
        main: {
          server: ['ldap://localhost:3389'],
          binddn: user.dn,
          bindpw: user.password,
          basedn: 'dc=example,dc=com',
        },
      }),
    },
  }
  connection.server.notes.ldappool.config.authz = {
    searchfilter: '(&(objectclass=*)(uid=%u)(mailLocalAddress=%a))',
  }
  done()

})

ldapDescribe('_verify_address', () => {
  beforeEach(_set_up)

  it('1 entry', async () => {
    assert.equal(true, await plugin._verify_address(user.uid, user.mail, connection))
  })

  it('0 entries', async () => {
    assert.equal(false, await plugin._verify_address('alien', 'unknown', connection))
  })

  it('2 entries', async () => {
    const pool = connection.server.notes.ldappool
    pool.config.authz.searchfilter = '(&(objectclass=*)(|(uid=%u)(uid=user2)))'
    assert.equal(true, await plugin._verify_address('user1', 'who cares', connection))
  })

  it('invalid search filter', async () => {
    const pool = connection.server.notes.ldappool
    pool.config.authz.searchfilter = '(&(objectclass=*)(|(uid=%u'
    await assert.rejects(plugin._verify_address(user.uid, user.mail, connection), {
      message: 'unbalanced parentheses',
    })
  })

  it('no pool', async () => {
    connection.server.notes.ldappool = undefined
    await assert.rejects(plugin._verify_address(user.uid, user.mail, connection), {
      message: 'LDAP Pool not found!',
    })
  })
})

ldapDescribe('_get_search_conf', () => {
  beforeEach(_set_up)

  it('get defaults', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    const pool = connection.server.notes.ldappool
    const opts = plugin._get_search_conf('testUid', 'testMail', connection)
    assert.equal(opts.basedn, pool.config.basedn)
    assert.equal(opts.filter, '(&(objectclass=*)(uid=testUid)(mailLocalAddress=testMail))')
    assert.equal(opts.scope, pool.config.scope)
    assert.equal(opts.attributes.toString(), ['dn'].toString())
    done()

}))

  it('get userdef', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    const pool = connection.server.notes.ldappool
    pool.config.authz.basedn = 'hop around as you like'
    pool.config.authz.searchfilter = '(&(objectclass=posixAccount)(uid=%u)(mail=%a))'
    pool.config.authz.scope = 'one two three'
    const opts = plugin._get_search_conf('testUid', 'testMail', connection)
    assert.equal(opts.basedn, 'hop around as you like')
    assert.equal(opts.filter, '(&(objectclass=posixAccount)(uid=testUid)(mail=testMail))')
    assert.equal(opts.scope, 'one two three')
    assert.equal(opts.attributes.toString(), ['dn'].toString())
    done()

}))

  it('escapes %u and %a substitutions per RFC 4515', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    const opts = plugin._get_search_conf('*)(uid=*', 'a)(b', connection)
    assert.equal(
      opts.filter,
      '(&(objectclass=*)(uid=\\2a\\29\\28uid=\\2a)(mailLocalAddress=a\\29\\28b))',
    )
    done()

}))
})

ldapDescribe('check_authz', () => {
  beforeEach(_set_up)

  it('ok', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    connection.notes = { auth_user: 'user1' }
    plugin.check_authz(
      function (err) {
        assert.equal(undefined, err)
        done()
      },
      connection,
      [new Address('<user1@example.com>')],
    )

}))

  it('deny if not authorized', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    connection.notes = { auth_user: 'user1' }
    plugin.check_authz(
      function (err) {
        assert.equal(constants.deny, err)
        done()
      },
      connection,
      [new Address('user2@example.com')],
    )

}))

  it('denysoft on error', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    connection.server.notes.ldappool.config.authz.searchfilter = '(&(objectclass=*)(|(uid=%u'
    connection.notes = { auth_user: 'user1' }
    plugin.check_authz(
      function (err) {
        assert.equal(constants.denysoft, err)
        done()
      },
      connection,
      [new Address('user1@example.com')],
    )

}))

  it('ignore invalid params: missing auth_user', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.check_authz(
      function (err) {
        assert.ifError(err)
        done()
      },
      connection,
      [new Address('user1@example.com')],
    )

}))

  it('ignore invalid params: missing address', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.check_authz(function (err) {
      assert.ifError(err)
      done()
    }, connection)

}))
})
