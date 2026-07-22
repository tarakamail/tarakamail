import { LdapPool } from './lib/pool'

import util from 'util'
import authn from './lib/authn'
import aliasesModule from './lib/aliases'
import rcptTo from './lib/rcpt_to'
import authz from './lib/authz'





const authCommand = 'AUTH'
const authMethodPlain = 'PLAIN'
const authMethodLogin = 'LOGIN'

function handleAuthn(next, connection, params) {
  // we use this as hook so we can ignore auth calls with disabled auth plugin
  // see: auth/auth_base.js, hook_unrecognized_command
  if (!connection.server.notes.ldappool.config.authn) return next()

  if (params[0].toUpperCase() === authCommand && params[1]) {
    return this.selectAuthMethod(next, connection, params.slice(1).join(' '))
  }

  if (!connection.notes.authenticating) return next()

  switch (connection.notes.authMethod) {
    case authMethodLogin:
      this.authLogin(next, connection, params)
      break
    case authMethodPlain:
      this.authPlain(next, connection, params)
      break
    default:
      next()
  }
}

let hookCapabilities = (next, connection) => {
  // default: don't offer AUTH unless session is encrypted
  if (connection.usingTls) {
    const methods = ['PLAIN', 'LOGIN']
    connection.capabilities.push(`AUTH ${methods.join(' ')}`)
    connection.notes.allowedAuthMethods = methods
  }
  next()
}

function checkPlainPasswd() {
  authn.checkPlainPasswd(...arguments)
}

function aliases(next, connection, params) {
  if (!connection.server.notes.ldappool.config.aliases) return next()

  aliasesModule.aliases(...arguments)
}

function checkRcpt(next, connection, params) {
  if (!connection.server.notes.ldappool.config.rcptTo) return next()

  rcptTo.checkRcpt.apply(rcptTo, arguments)
}

function checkAuthz(next, connection, params) {
  if (!connection.server.notes.ldappool.config.authz) return next()

  authz.checkAuthz.apply(authz, arguments)
}

function register() {
  this.inherits('auth/auth_base')
  this.registerHook('init_master', '_init_ldappool')
  this.registerHook('init_child', '_init_ldappool')
  this.registerHook('rcpt', 'aliases')
  this.registerHook('rcpt', 'check_rcpt')
  this.registerHook('mail', 'check_authz')
  this.registerHook('unrecognized_command', 'handle_authn')
  this._loadLdapIni()
}

function _loadLdapIni() {
  this.loginfo('loading ldap.ini')
  const cfg = this.config.get('ldap.ini', () => {
    this._loadLdapIni()
  })

  if (this._pool) {
    this._pool._setConfig(cfg)
    this.logdebug(`Current config: ${util.inspect(this._pool.config)}`)
  } else {
    this._tmpPoolConfig = cfg
  }
}

function _initLdappool(next, server) {
  if (!server.notes.ldappool) {
    server.notes.ldappool = new LdapPool()
    if (this._tmpPoolConfig) {
      server.notes.ldappool._setConfig(this._tmpPoolConfig)
      this._tmpPoolConfig = undefined
      this.logdebug(`Current config: ${util.inspect(server.notes.ldappool.config)}`)
    }
  }
  this._pool = server.notes.ldappool
  next()
}

function shutdown(next) {
  if (this._pool) this._pool.close(next || function () {})
}

export { _initLdappool, _loadLdapIni, aliases, checkAuthz, checkPlainPasswd, checkRcpt, handleAuthn, hookCapabilities, register, shutdown }

const plugin = { _initLdappool, _loadLdapIni, aliases, checkAuthz, checkPlainPasswd, checkRcpt, handleAuthn, hookCapabilities, register, shutdown }
export default plugin
