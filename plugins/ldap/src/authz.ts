import { escapeFilter } from './escape'
import { searchAll, poolGet } from './ldap-promise'

import util from 'util'
import constants from '@tarakamail/core/constants'


async function _verifyAddress(uid, address, connection) {
  const pool = connection.server.notes.ldappool
  if (!pool) {
    connection.logerror(`Could not verify address ${address}  for UID ${uid}`)
    throw new Error('LDAP Pool not found!')
  }

  try {
    const client = await poolGet(pool)
    const config = this._getSearchConf(uid, address, connection)
    connection.logdebug(`Verifying address: ${util.inspect(config)}`)
    const entries = await searchAll(client, config.basedn, config)
    return entries.length > 0
  } catch (err) {
    connection.logerror(`Could not verify address ${address}  for UID ${uid}`)
    connection.logdebug(`${util.inspect(err)}`)
    throw err
  }
}

let _getSearchConf = (user, address, connection) => {
  const pool = connection.server.notes.ldappool
  let filter = pool.config.authz.searchfilter || '(&(objectclass=*)(uid=%u)(mail=%a))'
  filter = filter.replace(/%u/g, escapeFilter(user)).replace(/%a/g, escapeFilter(address))
  return {
    basedn: pool.config.authz.basedn || pool.config.basedn,
    filter,
    scope: pool.config.authz.scope || pool.config.scope,
    attributes: ['dn'],
  }
}

async function checkAuthz(next, connection, params) {
  if (
    !connection.notes ||
    !connection.notes.authUser ||
    !params ||
    !params[0] ||
    !params[0].address
  ) {
    connection.logerror(
      `${
        'Ignoring invalid call. Given params are ' + ' connection.notes:'
      }${util.inspect(connection.notes)} and params:${util.inspect(params)}`,
    )
    return next()
  }
  const uid = connection.notes.authUser
  const address = params[0].address
  try {
    const verified = await this._verifyAddress(uid, address, connection)
    if (verified) return next()
    next(
      constants.deny,
      `User ${util.inspect(uid)} not allowed to send from address ${util.inspect(address)}.`,
    )
  } catch (err) {
    connection.logerror(`Could not use LDAP to match address to uid: ${err.message}`)
    next(constants.denysoft)
  }
}

export { _getSearchConf, _verifyAddress, checkAuthz }

const defaultExport = { _getSearchConf, _verifyAddress, checkAuthz }
export default defaultExport
