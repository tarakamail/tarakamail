import constants from '@tarakamail/core/constants'
import ipaddr from 'ipaddr.js'


function register() {
  this.inherits('@tarakamail/plugin-redis')

  this.loadLimitIni()
  let needsRedis = 0

  if (this.cfg.concurrency.enabled) {
    needsRedis++
    this.registerHook('connect_init', 'conn_concur_incr')
    this.registerHook('connect', 'check_concurrency')
    this.registerHook('disconnect', 'conn_concur_decr')
  }

  if (this.cfg.errors.enabled) {
    for (const hook of ['helo', 'ehlo', 'mail', 'rcpt', 'data']) {
      this.registerHook(hook, 'max_errors')
    }
  }

  if (this.cfg.recipients.enabled) {
    this.registerHook('rcpt', 'max_recipients')
  }

  if (this.cfg.unrecognizedCommands.enabled) {
    this.registerHook('unrecognized_command', 'max_unrecognized_commands')
  }

  if (this.cfg.rateConn.enabled) {
    needsRedis++
    this.registerHook('connect_init', 'rate_conn_incr')
    this.registerHook('connect', 'rate_conn_enforce')
  }
  if (this.cfg.rateRcptHost.enabled) {
    needsRedis++
    this.registerHook('connect', 'rate_rcpt_host_enforce')
    this.registerHook('rcpt', 'rate_rcpt_host_incr')
  }
  if (this.cfg.rateRcptSender.enabled) {
    needsRedis++
    this.registerHook('rcpt', 'rate_rcpt_sender')
  }
  if (this.cfg.rateRcptNull.enabled) {
    needsRedis++
    this.registerHook('rcpt', 'rate_rcpt_null')
  }
  if (this.cfg.rateRcpt.enabled) {
    needsRedis++
    this.registerHook('rcpt', 'rate_rcpt')
  }

  if (this.cfg.outbound.enabled) {
    needsRedis++
    this.registerHook('send_email', 'outbound_increment')
    this.registerHook('delivered', 'outbound_decrement')
    this.registerHook('deferred', 'outbound_decrement')
    this.registerHook('bounce', 'outbound_decrement')
  }

  if (this.cfg.rateOutbound?.enabled) {
    needsRedis++
    this.registerHook('send_email', 'rate_outbound')
  }

  if (needsRedis) {
    this.registerHook('init_master', 'init_redis_plugin')
    this.registerHook('init_child', 'init_redis_plugin')
    // after init_redis_plugin so this.db is ready when it runs
    this.registerHook('init_master', 'prune_stale_keys')
  }
}

function loadLimitIni() {
  this.cfg = this.config.get(
    'limit.ini',
    {
      booleans: [
        '-outbound.enabled',
        '-rate_outbound.enabled',
        '-recipients.enabled',
        '-unrecognized_commands.enabled',
        '-errors.enabled',
        '-rate_conn.enabled',
        '-rate_rcpt.enabled',
        '-rate_rcpt_host.enabled',
        '-rate_rcpt_sender.enabled',
        '-rate_rcpt_null.enabled',
        '-concurrency_history.enabled',
        '-recipients_history.enabled',
        '-rate_conn_history.enabled',
      ],
    },
    () => {
      this.loadLimitIni()
    },
  )

  if (!this.cfg.concurrency) {
    // no config file
    this.cfg.concurrency = {}
  }

  this.mergeRedisIni()
}

function shutdown() {
  if (this.db) this.db.quit()
}

function maxUnrecognizedCommands(next, connection, cmd) {
  if (!this.cfg.unrecognizedCommands) return next()

  connection.results.push(this, { unrecCmds: cmd, emit: true })

  const max = parseFloat(this.cfg.unrecognizedCommands.max)
  if (!max || isNaN(max)) return next()

  const uc = connection.results.get(this).unrecCmds
  if (!uc || !uc.length) return next()

  if (uc.length <= max) return next()

  connection.results.add(this, { fail: 'unrec_cmds.max' })
  this.penalize(connection, true, 'Too many unrecognized commands', next)
}

function maxErrors(next, connection) {
  if (!this.cfg.errors) return next() // disabled in config

  const max = parseFloat(this.cfg.errors.max)
  if (!max || isNaN(max)) return next()

  if (connection.errors <= max) return next()

  connection.results.add(this, { fail: 'errors.max' })
  this.penalize(connection, true, 'Too many errors', next)
}

function maxRecipients(next, connection, params) {
  if (!this.cfg.recipients) return next() // disabled in config

  const max = this.getLimit('recipients', connection)
  if (Number(max) === 0) return next() // 0 = unlimited
  if (!max || isNaN(max)) return next()

  const c = connection.rcptCount
  const count = c.accept + c.tempfail + c.reject + 1
  if (count <= max) return next()

  connection.results.add(this, { fail: 'recipients.max' })
  this.penalize(connection, false, 'Too many recipient attempts', next)
}

function getHistoryLimit(type, connection) {
  const historyCfg = `${type}History`
  if (!this.cfg[historyCfg] || !this.cfg[historyCfg].enabled) return

  const historyPlugin = this.cfg[historyCfg].plugin
  if (!historyPlugin) return

  const results = connection.results.get(historyPlugin)
  if (!results) {
    connection.logerror(
      this,
      `no ${historyPlugin} results, disabling history due to misconfiguration`,
    )
    delete this.cfg[historyCfg]
    return
  }

  if (results.history === undefined) {
    connection.logdebug(this, `no history from : ${historyPlugin}`)
    return
  }

  const history = parseFloat(results.history)
  connection.logdebug(this, `history: ${history}`)
  if (isNaN(history)) return

  if (history > 0) return this.cfg[historyCfg].good
  if (history < 0) return this.cfg[historyCfg].bad
  return this.cfg[historyCfg].none
}

function getLimit(type, connection) {
  if (type === 'recipients') {
    if (connection.relaying && this.cfg.recipients.maxRelaying) {
      return this.cfg.recipients.maxRelaying
    }
  }

  if (this.cfg[`${type}History`]) {
    const history = this.getHistoryLimit(type, connection)
    if (history !== undefined) return history
  }

  return this.cfg[type].max ?? this.cfg[type].default
}

async function connConcurIncr(next, connection) {
  if (!this.db) return next()
  if (!this.cfg.concurrency) return next()

  const dbkey = this.getConcurrencyKey(connection)

  try {
    const count = await this.db.incr(dbkey)

    if (isNaN(count)) {
      connection.results.add(this, { err: 'conn_concur_incr got isNaN' })
      return next()
    }

    connection.results.add(this, { concurrentCount: count })

    // repair negative concurrency counters
    if (count < 1) {
      connection.results.add(this, {
        msg: `resetting concurrent ${count} to 1`,
      })
      await this.db.set(dbkey, 1)
    }

    await this.db.expire(dbkey, 3 * 60) // 3 minute lifetime
  } catch (err) {
    connection.results.add(this, { err: `connConcurIncr:${err}` })
  }
  next()
}

function getConcurrencyKey(connection) {
  return `concurrency|${connection.remote.ip}`
}

// Key families where every live key carries a TTL (incr and decr both arm
// one). A TTL-less key is therefore an orphan leaked by older versions: a
// decremented-after-expiry concurrency key (AUD-04), or an outbound bucket
// from a domain-less decrement. The paired ttl is the family's own lifetime.
const staleKeyFamilies = [
  { match: 'concurrency|*', ttl: 3 * 60 },
  { match: 'outbound-rate:*', ttl: 300 },
]

// One-time startup sweep: arm the family TTL on any orphan so it self-clears.
// Arm rather than delete so an in-flight key's counter is never dropped; an
// active key simply re-arms its own TTL on the next write.
async function pruneStaleKeys(next) {
  if (!this.db) return next()

  try {
    for (const { match, ttl } of staleKeyFamilies) {
      let cursor = '0'
      do {
        const res = await this.db.scan(cursor, { MATCH: match, COUNT: 100 })
        cursor = res.cursor
        for (const key of res.keys) {
          if ((await this.db.ttl(key)) === -1) await this.db.expire(key, ttl)
        }
      } while (cursor !== '0')
    }
  } catch (err) {
    this.logerror(`prune_stale_keys: ${err}`)
  }
  next()
}

function checkConcurrency(next, connection) {
  const max = this.getLimit('concurrency', connection)
  if (Number(max) === 0) return next() // 0 = unlimited, not a misconfiguration
  if (!max || isNaN(max)) {
    connection.results.add(this, { err: 'concurrency: no limit?!' })
    return next()
  }

  const count = parseInt(connection.results.get(this.name).concurrentCount)
  if (isNaN(count)) {
    connection.results.add(this, { err: 'concurrent.unset' })
    return next()
  }

  connection.results.add(this, { concurrent: `${count}/${max}` })

  if (count <= max) return next()

  connection.results.add(this, { fail: 'concurrency.max' })

  this.penalize(connection, true, 'Too many concurrent connections', next)
}

function penalize(connection, disconnect, msg, next) {
  const code = disconnect ? constants.DENYSOFTDISCONNECT : constants.DENYSOFT

  if (!this.cfg.main.tarpitDelay) return next(code, msg)

  const delay = this.cfg.main.tarpitDelay
  connection.loginfo(this, `tarpitting for ${delay}s`)

  setTimeout(() => {
    if (!connection) return
    next(code, msg)
  }, delay * 1000)
}

async function connConcurDecr(next, connection) {
  if (!this.db) return next()
  if (!this.cfg.concurrency) return next()

  try {
    const dbkey = this.getConcurrencyKey(connection)
    await this.db.incrBy(dbkey, -1)
    // a late decrement can recreate a key whose incr-set expiry already
    // lapsed (connections outliving the 3m TTL); re-arm it so it can't leak
    await this.db.expire(dbkey, 3 * 60)
  } catch (err) {
    connection.results.add(this, { err: `connConcurDecr:${err}` })
  }
  next()
}

function getHostKey(type, connection) {
  if (!this.cfg[type]) {
    connection.results.add(this, { err: `${type}: not configured` })
    return
  }

  let ip
  /* eslint no-useless-assignment: off */
  let isIpv6 = false
  try {
    const parsed = ipaddr.parse(connection.remote.ip)
    isIpv6 = parsed.kind() === 'ipv6'
    // ipaddr.js `kind` is a method; once we stringify `ip` below it is no
    // longer an ipaddr object, so capture the family in `is_ipv6` first.
    // IPv6 is normalized (groups uncompressed, no `::`) so the `:`-split
    // prefix walk below is deterministic.
    ip = isIpv6 ? parsed.toNormalizedString() : parsed.toString()
  } catch (err) {
    connection.results.add(this, { err: `${type}: ${err.message}` })
    return
  }

  const ipArray = isIpv6 ? ip.split(':') : ip.split('.')
  while (ipArray.length) {
    const part = isIpv6 ? ipArray.join(':') : ipArray.join('.')
    if (this.cfg[type][part] || this.cfg[type][part] === 0) {
      return [part, this.cfg[type][part]]
    }
    ipArray.pop()
  }

  // rDNS
  if (connection.remote.host) {
    const rdnsArray = connection.remote.host.toLowerCase().split('.')
    while (rdnsArray.length) {
      const part2 = rdnsArray.join('.')
      if (this.cfg[type][part2] || this.cfg[type][part2] === 0) {
        return [part2, this.cfg[type][part2]]
      }
      rdnsArray.pop()
    }
  }

  if (this.cfg[`${type}History`]) {
    const history = this.getHistoryLimit(type, connection)
    if (history !== undefined) return [ip, history]
  }

  // Custom Default
  if (this.cfg[type].default) {
    return [ip, this.cfg[type].default]
  }

  // Default 0 = unlimited
  return [ip, 0]
}

function getMailKey(type, mail) {
  if (!this.cfg[type] || !mail) return

  // Full e-mail address (e.g. smf@fsl.com)
  const email = mail.address
  if (this.cfg[type][email] || this.cfg[type][email] === 0) {
    return [email, this.cfg[type][email]]
  }

  // RHS parts e.g. host.sub.sub.domain.com
  if (mail.host) {
    const rhsSplit = mail.host.toLowerCase().split('.')
    while (rhsSplit.length) {
      const part = rhsSplit.join('.')
      if (this.cfg[type][part] || this.cfg[type][part] === 0) {
        return [part, this.cfg[type][part]]
      }
      rhsSplit.pop()
    }
  }

  // Custom Default
  if (this.cfg[type].default) {
    return [email, this.cfg[type].default]
  }

  // Default 0 = unlimited
  return [email, 0]
}

function getDomainKey(type, domain) {
  if (!this.cfg[type] || !domain) return [domain, 0]

  const parts = domain.toLowerCase().split('.')
  while (parts.length) {
    const part = parts.join('.')
    if (this.cfg[type][part] !== undefined) {
      return [part, this.cfg[type][part]]
    }
    parts.shift() // remove leftmost (most specific) subdomain label
  }

  if (this.cfg[type].default) {
    return [domain, this.cfg[type].default]
  }

  return [domain, 0]
}

function getTTL(value) {
  const match = /^(\d+)(?:\/(\d+)(\S)?)?$/.exec(value)
  if (!match) return

  const qty = match[2]
  const units = match[3]

  let ttl = qty ? parseInt(qty, 10) : 60 // Default 60s
  if (!units) return ttl

  // Unit
  switch (units.toLowerCase()) {
    case 's': // Default is seconds
      break
    case 'm':
      ttl *= 60 // minutes
      break
    case 'h':
      ttl *= 60 * 60 // hours
      break
    case 'd':
      ttl *= 60 * 60 * 24 // days
      break
    default:
      return // unrecognized unit: signal a syntax error to the caller
  }
  return ttl
}

function parseLimit(value) {
  const match = /^([\d]+)/.exec(value)
  if (!match) return 0
  return parseInt(match[1], 10)
}

async function rateLimit(connection, key, value) {
  if (value === 0) {
    // Limit disabled for this host
    connection.loginfo(this, `rate limit disabled for: ${key}`)
    return false
  }

  // CAUTION: !value would match that 0 value -^
  if (!key || !value) return
  if (!this.db) return

  const limit = parseLimit(value)
  const ttl = getTTL(value)

  if (!limit || !ttl) {
    connection.results.add(this, {
      err: `syntax error: key=${key} value=${value}`,
    })
    return
  }

  connection.logdebug(this, `key=${key} limit=${limit} ttl=${ttl}`)

  try {
    const newval = await this.db.incr(key)
    if (newval === 1) await this.db.expire(key, ttl)
    return parseInt(newval, 10) > limit // boolean
  } catch (err) {
    connection.results.add(this, { err: `${key}:${err}` })
  }
}

async function rateRcptHostIncr(next, connection) {
  if (!this.db) return next()

  const [key, value] = this.getHostKey('rateRcptHost', connection) ?? []
  if (!key || !value) return next()

  try {
    const newval = await this.db.incr(`rate_rcpt_host:${key}`)
    if (newval === 1)
      await this.db.expire(`rate_rcpt_host:${key}`, getTTL(value))
  } catch (err) {
    connection.results.add(this, { err })
  }
  next()
}

async function rateRcptHostEnforce(next, connection) {
  if (!this.db) return next()

  const [key, value] = this.getHostKey('rateRcptHost', connection) ?? []
  if (!key || !value) return next()

  const limit = parseLimit(value)
  if (!limit) {
    connection.results.add(this, { err: `rateRcptHost:syntax:${value}` })
    return next()
  }

  try {
    const result = await this.db.get(`rate_rcpt_host:${key}`)

    if (!result) return next()
    connection.results.add(this, {
      rateRcptHost: `${key}:${result}:${value}`,
    })

    if (result <= limit) return next()

    connection.results.add(this, { fail: 'rateRcptHost' })
    this.penalize(connection, false, 'recipient rate limit exceeded', next)
  } catch (err) {
    connection.results.add(this, { err: `rateRcptHost:${err}` })
    next()
  }
}

async function rateConnIncr(next, connection) {
  if (!this.db) return next()

  const [key, value] = this.getHostKey('rateConn', connection) ?? []
  if (!key || !value) return next()

  const ttl = getTTL(value)
  if (!ttl) {
    connection.results.add(this, { err: `rateConn:syntax:${value}` })
    return next()
  }

  try {
    await this.db.hIncrBy(`rate_conn:${key}`, (+new Date()).toString(), 1)
    // extend key expiration on every new connection
    await this.db.expire(`rate_conn:${key}`, ttl * 2)
  } catch (err) {
    connection.results.add(this, { err })
  }
  next()
}

async function rateConnEnforce(next, connection) {
  if (!this.db) return next()

  const [key, value] = this.getHostKey('rateConn', connection) ?? []
  if (!key || !value) return next()

  const limit = parseLimit(value)
  const ttl = getTTL(value)
  if (!limit || !ttl) {
    connection.results.add(this, { err: `rateConn:syntax:${value}` })
    return next()
  }

  try {
    const tstamps = await this.db.hGetAll(`rate_conn:${key}`)
    if (!tstamps) {
      connection.results.add(this, { err: 'rateConn:noTstamps' })
      return next()
    }

    const periodStartTs = Date.now() - ttl * 1000

    const stale = []
    let connectionsInTtlPeriod = 0
    for (const ts of Object.keys(tstamps)) {
      if (parseInt(ts, 10) < periodStartTs) {
        stale.push(ts)
        continue
      }
      connectionsInTtlPeriod =
        connectionsInTtlPeriod + parseInt(tstamps[ts], 10)
    }
    if (stale.length) await this.db.hDel(`rate_conn:${key}`, stale)
    connection.results.add(this, {
      rateConn: `${connectionsInTtlPeriod}:${value}`,
    })

    if (connectionsInTtlPeriod <= limit) return next()

    connection.results.add(this, { fail: 'rateConn' })

    this.penalize(connection, true, 'connection rate limit exceeded', next)
  } catch (err) {
    connection.results.add(this, { err: `rateConn:${err}` })
    next()
  }
}

async function rateRcptSender(next, connection, params) {
  const [key, value] =
    this.getMailKey('rateRcptSender', connection.transaction.mailFrom) ??
    []
  connection.results.add(this, { rateRcptSender: value })

  const over = await this.rateLimit(
    connection,
    `rate_rcpt_sender:${key}`,
    value,
  )
  if (!over) return next()

  connection.results.add(this, { fail: 'rateRcptSender' })
  this.penalize(connection, false, 'rcpt rate limit exceeded', next)
}

async function rateRcptNull(next, connection, params) {
  if (!params) return next()
  if (Array.isArray(params)) params = params[0]
  // Only applies to messages from the null sender (DSN/MDN traffic).
  // Key the counter by recipient.
  if (!connection.transaction?.mailFrom?.isNull?.()) return next()

  const [key, value] = this.getMailKey('rateRcptNull', params) ?? []
  connection.results.add(this, { rateRcptNull: value })

  const over = await this.rateLimit(connection, `rate_rcpt_null:${key}`, value)
  if (!over) return next()

  connection.results.add(this, { fail: 'rateRcptNull' })
  this.penalize(connection, false, 'null recip rate limit', next)
}

async function rateRcpt(next, connection, params) {
  const plugin = this
  if (Array.isArray(params)) params = params[0]

  const [key, value] = plugin.getMailKey('rateRcpt', params) ?? []
  connection.results.add(plugin, { rateRcpt: value })

  const over = await plugin.rateLimit(connection, `rate_rcpt:${key}`, value)
  if (!over) return next()

  connection.results.add(plugin, { fail: 'rateRcpt' })
  plugin.penalize(connection, false, 'rate limit exceeded', next)
}

/*
 *        Outbound Rate Limits
 *
 */

function getOutDom(hmail) {
  // outbound isn't internally consistent using hmail.domain and hmail.todo.domain.
  // TODO: fix haraka/Haraka/outbound/HMailItem to be internally consistent.
  return hmail?.todo?.domain || hmail?.domain
}

function getOutKey(domain) {
  return `outbound-rate:${domain}`
}

async function outboundIncrement(next, hmail) {
  if (!this.db) return next()

  const outDom = getOutDom(hmail)
  if (!outDom) return next() // no domain: nothing to key a counter on
  const outKey = getOutKey(outDom)

  try {
    let count = await this.db.hIncrBy(outKey, 'TOTAL', 1)

    await this.db.expire(outKey, 300) // 5 min expire

    if (!this.cfg.outbound[outDom]) return next()
    const limit = parseInt(this.cfg.outbound[outDom], 10)
    if (!limit) return next()

    count = parseInt(count, 10)
    if (count <= limit) return next()

    await this.db.hIncrBy(outKey, 'TOTAL', -1) // undo the increment
    const delay = this.cfg.outbound.delay || 30
    next(constants.delay, delay)
  } catch (err) {
    this.logerror(`outbound_increment: ${err}`)
    next() // just deliver
  }
}

async function outboundDecrement(next, hmail) {
  if (!this.db) return next()

  const domain = getOutDom(hmail)
  if (!domain) return next() // no domain: nothing to decrement

  try {
    await this.db.hIncrBy(getOutKey(domain), 'TOTAL', -1)
  } catch (err) {
    this.logerror(`outbound_decrement: ${err}`)
  }
  next()
}

async function rateOutbound(next, hmail) {
  if (!this.db) return next()

  const domain = getOutDom(hmail)
  const [key, value] = this.getDomainKey('rateOutbound', domain)

  if (value === 0) return next() // explicitly disabled for this domain
  if (!key || !value) return next()

  const limit = parseLimit(value)
  const ttl = getTTL(value)
  if (!limit || !ttl) return next()

  try {
    const count = await this.db.incr(`rate_outbound:${key}`)
    if (count === 1) await this.db.expire(`rate_outbound:${key}`, ttl)
    if (parseInt(count, 10) > limit)
      return next(constants.delay, parseInt(ttl, 10))
    next()
  } catch (err) {
    this.logerror(`rate_outbound: ${err}`)
    next() // fail-open: deliver rather than silently drop
  }
}

export { checkConcurrency, connConcurDecr, connConcurIncr, getConcurrencyKey, getDomainKey, getHistoryLimit, getHostKey, getLimit, getMailKey, loadLimitIni, maxErrors, maxRecipients, maxUnrecognizedCommands, outboundDecrement, outboundIncrement, penalize, pruneStaleKeys, rateConnEnforce, rateConnIncr, rateLimit, rateOutbound, rateRcpt, rateRcptHostEnforce, rateRcptHostIncr, rateRcptNull, rateRcptSender, register, shutdown }

const plugin = { checkConcurrency, connConcurDecr, connConcurIncr, getConcurrencyKey, getDomainKey, getHistoryLimit, getHostKey, getLimit, getMailKey, loadLimitIni, maxErrors, maxRecipients, maxUnrecognizedCommands, outboundDecrement, outboundIncrement, penalize, pruneStaleKeys, rateConnEnforce, rateConnIncr, rateLimit, rateOutbound, rateRcpt, rateRcptHostEnforce, rateRcptHostIncr, rateRcptNull, rateRcptSender, register, shutdown }
export default plugin
