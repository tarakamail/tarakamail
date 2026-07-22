import { escapeFilter } from './escape'
import { searchAll, poolGet } from './ldap-promise'

import util from 'util'
import constants from '@tarakamail/core/constants'


async function _verifyExistence(address, connection) {
  const pool = connection.server.notes.ldappool
  if (!pool) {
    connection.logerror(`Could not verify address ${address}`)
    throw new Error('LDAP Pool not found!')
  }

  try {
    const client = await poolGet(pool)
    const config = this._getSearchConf(address, connection)
    connection.logdebug(`Verifying existence: ${util.inspect(config)}`)
    const entries = await searchAll(client, config.basedn, config)
    return entries.length > 0
  } catch (err) {
    connection.logerror(`Could not verify address ${address}`)
    connection.logdebug(`${util.inspect(err)}`)
    throw err
  }
}

let _getSearchConf = (address, connection) => {
  const pool = connection.server.notes.ldappool
  let filter = pool.config.rcptTo.searchfilter || '(&(objectclass=*)(mail=%a))'
  filter = filter.replace(/%a/g, escapeFilter(address))
  return {
    basedn: pool.config.rcptTo.basedn || pool.config.basedn,
    filter,
    scope: pool.config.rcptTo.scope || pool.config.scope,
    attributes: ['dn'],
  }
}

async function checkRcpt(next, connection, params) {
  if (!params || !params[0] || !params[0].address) {
    connection.logerror(
      `Ignoring invalid call. Given connection.transaction: ${util.inspect(connection.transaction)}`,
    )
    return next()
  }
  try {
    const exists = await this._verifyExistence(params[0].address, connection)
    next(exists ? constants.ok : constants.deny)
  } catch (err) {
    connection.logerror(`Could not use LDAP for address check: ${err.message}`)
    next(constants.denysoft)
  }
}

export { _getSearchConf, _verifyExistence, checkRcpt }

const defaultExport = { _getSearchConf, _verifyExistence, checkRcpt }
export default defaultExport
