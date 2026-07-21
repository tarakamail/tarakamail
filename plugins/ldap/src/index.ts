import { LdapPool } from './lib/pool'

import util from 'util'
import authn from './lib/authn'
import aliasesModule from './lib/aliases'
import rcpt_to from './lib/rcpt_to'
import authz from './lib/authz'





const AUTH_COMMAND = 'AUTH'
const AUTH_METHOD_PLAIN = 'PLAIN'
const AUTH_METHOD_LOGIN = 'LOGIN'

function handle_authn(next, connection, params) {
  // we use this as hook so we can ignore auth calls with disabled auth plugin
  // see: auth/auth_base.js, hook_unrecognized_command
  if (!connection.server.notes.ldappool.config.authn) return next()

  if (params[0].toUpperCase() === AUTH_COMMAND && params[1]) {
    return this.select_auth_method(next, connection, params.slice(1).join(' '))
  }

  if (!connection.notes.authenticating) return next()

  switch (connection.notes.auth_method) {
    case AUTH_METHOD_LOGIN:
      this.auth_login(next, connection, params)
      break
    case AUTH_METHOD_PLAIN:
      this.auth_plain(next, connection, params)
      break
    default:
      next()
  }
}

let hook_capabilities = (next, connection) => {
  // default: don't offer AUTH unless session is encrypted
  if (connection.using_tls) {
    const methods = ['PLAIN', 'LOGIN']
    connection.capabilities.push(`AUTH ${methods.join(' ')}`)
    connection.notes.allowed_auth_methods = methods
  }
  next()
}

function check_plain_passwd() {
  authn.check_plain_passwd(...arguments)
}

function aliases(next, connection, params) {
  if (!connection.server.notes.ldappool.config.aliases) return next()

  aliasesModule.aliases(...arguments)
}

function check_rcpt(next, connection, params) {
  if (!connection.server.notes.ldappool.config.rcpt_to) return next()

  rcpt_to.check_rcpt.apply(rcpt_to, arguments)
}

function check_authz(next, connection, params) {
  if (!connection.server.notes.ldappool.config.authz) return next()

  authz.check_authz.apply(authz, arguments)
}

function register() {
  this.inherits('auth/auth_base')
  this.register_hook('init_master', '_init_ldappool')
  this.register_hook('init_child', '_init_ldappool')
  this.register_hook('rcpt', 'aliases')
  this.register_hook('rcpt', 'check_rcpt')
  this.register_hook('mail', 'check_authz')
  this.register_hook('unrecognized_command', 'handle_authn')
  this._load_ldap_ini()
}

function _load_ldap_ini() {
  this.loginfo('loading ldap.ini')
  const cfg = this.config.get('ldap.ini', () => {
    this._load_ldap_ini()
  })

  if (this._pool) {
    this._pool._set_config(cfg)
    this.logdebug(`Current config: ${util.inspect(this._pool.config)}`)
  } else {
    this._tmp_pool_config = cfg
  }
}

function _init_ldappool(next, server) {
  if (!server.notes.ldappool) {
    server.notes.ldappool = new LdapPool()
    if (this._tmp_pool_config) {
      server.notes.ldappool._set_config(this._tmp_pool_config)
      this._tmp_pool_config = undefined
      this.logdebug(`Current config: ${util.inspect(server.notes.ldappool.config)}`)
    }
  }
  this._pool = server.notes.ldappool
  next()
}

function shutdown(next) {
  if (this._pool) this._pool.close(next || function () {})
}

export { _init_ldappool, _load_ldap_ini, aliases, check_authz, check_plain_passwd, check_rcpt, handle_authn, hook_capabilities, register, shutdown }

const plugin = { _init_ldappool, _load_ldap_ini, aliases, check_authz, check_plain_passwd, check_rcpt, handle_authn, hook_capabilities, register, shutdown }
export default plugin
