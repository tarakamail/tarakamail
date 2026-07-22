import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'

import { URL } from 'node:url'
// rcpt_to.routes - per email/domain mail routes
//
// validates incoming recipients against flat file & Redis
// routes mail based on per-email or per-domain specified routes

function register() {
  this.inherits('@tarakamail/plugin-redis')

  this.cfg = {}
  this.routeList = {}

  this.loadRcptToRoutesIni()

  if (this.cfg.redis.opts.enabled) {
    this.mergeRedisIni()

    this.registerHook('init_master', 'init_redis_plugin')
    this.registerHook('init_child', 'init_redis_plugin')
  }

  this.registerHook('rcpt', 'rcpt')
  this.registerHook('get_mx', 'get_mx')
}

function loadRcptToRoutesIni() {
  const plugin = this
  plugin.cfg = plugin.config.get(
    'rcpt_to.routes.ini',
    {
      booleans: ['+redis.enabled'],
    },
    function () {
      plugin.loadRcptToRoutesIni()
    },
  )

  if (!plugin.cfg.redis) plugin.cfg.redis = {}

  plugin.cfg.redis.opts = {
    host: plugin.cfg.redis.serverIp || plugin.cfg.redis.host || '127.0.0.1',
    port: plugin.cfg.redis.serverPort || plugin.cfg.redis.port || 6379,
    enabled: plugin.cfg.redis.enabled ?? true,
  }

  const lowered = {}
  if (plugin.cfg.routes) {
    for (const key of Object.keys(plugin.cfg.routes)) {
      lowered[key.toLowerCase()] = plugin.cfg.routes[key]
    }
    plugin.routeList = lowered
  }
}

async function doFileSearch(txn, address, domain) {
  if (this.routeList[address]) {
    txn.results.add(this, { pass: 'file.email' })
    return OK
  }

  if (this.routeList[domain]) {
    txn.results.add(this, { pass: 'file.domain' })
    return OK
  }

  // not permitted (by this rcpt_to plugin)
  txn.results.add(this, { fail: 'file' })
}

function getRcptAddress(rcpt) {
  if (!rcpt.host) return [rcpt.address.toLowerCase()]

  return [rcpt.address.toLowerCase(), rcpt.host.toLowerCase()]
}

async function doRedisSearch(connection, address, domain) {
  const replies = await this.db.multi().get(address).get(domain).exec()

  try {
    // any replies from Redis with an MX?
    if (replies[0]) {
      connection.transaction.results.add(this, { pass: 'redis.email' })
      return OK
    }
    if (replies[1]) {
      connection.transaction.results.add(this, { pass: 'redis.domain' })
      return OK
    }

    // no redis record, try files
    return await this.doFileSearch(connection.transaction, address, domain)
  } catch (err) {
    connection.results.add(this, { err })
  }
}

async function rcpt(next, connection, params) {
  const txn = connection.transaction
  if (!txn) return next()

  const [address, domain] = this.getRcptAddress(params[0])
  if (!domain) {
    // ignore RCPT TO without an @
    txn.results.add(this, { fail: 'rcpt!domain' })
    return next()
  }

  // if we can't use redis, try files
  if (!this.cfg.redis.opts.enabled || !this.db || !(await this.redisPing())) {
    return next(await this.doFileSearch(txn, address, domain))
  }

  // redis connection open, try it
  next(await this.doRedisSearch(connection, address, domain))
}

function parseMx(entry) {
  try {
    const uri = new URL(entry)

    if (uri.protocol == 'lmtp:') {
      return {
        exchange: uri.hostname,
        port: uri.port,
        usingLmtp: true,
      }
    }

    if (uri.protocol == 'smtp:') {
      return {
        exchange: uri.hostname,
        port: uri.port,
      }
    }
  } catch (err) {
    this.logerror(`parse_mx: ${err} on ${entry}`)
  }

  return entry
}

function getMxFile(address, domain, next) {
  // check email adress for route
  if (this.routeList[address]) {
    return next(OK, this.parseMx(this.routeList[address]))
  }

  // check email domain for route
  if (this.routeList[domain]) {
    return next(OK, this.parseMx(this.routeList[domain]))
  }

  this.loginfo(`using DNS MX for: ${address}`)
  next()
}

async function getMx(next, hmail, domain) {
  // get email address
  let address = domain.toLowerCase()
  if (hmail && hmail.todo && hmail.todo.rcptTo && hmail.todo.rcptTo[0]) {
    address = hmail.todo.rcptTo[0].address.toLowerCase()
  } else {
    this.logerror('no rcpt from hmail, using domain')
  }

  // if we can't use redis, try files and return
  if (!this.cfg.redis.opts.enabled || !this.db || !(await this.redisPing())) {
    this.getMxFile(address, domain, next)
    return
  }

  // redis connection open, try it
  const replies = await this.db.multi().get(address).get(domain).exec()

  try {
    // got replies from Redis, any with an MX?
    if (replies[0]) return next(OK, this.parseMx(replies[0]))
    if (replies[1]) return next(OK, this.parseMx(replies[1]))

    // no redis record, try files
    this.getMxFile(address, domain, next)
  } catch (err) {
    this.logerror(err)
    next()
  }
}

function insertRoute(email, route) {
  // for importing, see http://redis.io/topics/mass-insert
  if (!this.cfg.redis.opts.enabled || !this.db) return false
  return this.db.set(email, route)
}

function deleteRoute(email) {
  if (!this.cfg.redis.opts.enabled || !this.db) return false
  return this.db.del(email)
}

export { deleteRoute, doFileSearch, doRedisSearch, getMx, getMxFile, getRcptAddress, insertRoute, loadRcptToRoutesIni, parseMx, rcpt, register }

const plugin = { deleteRoute, doFileSearch, doRedisSearch, getMx, getMxFile, getRcptAddress, insertRoute, loadRcptToRoutesIni, parseMx, rcpt, register }
export default plugin
