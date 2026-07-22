import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'

import { Address } from '@tarakamail/core/address'
import net from 'net'
import util from 'util'
import DSN from '@tarakamail/core/dsn'
import tlds from '@tarakamail/core/tld'
import netUtils from '@tarakamail/core/net'
import ipaddr from 'ipaddr.js'
// Greylisting plugin for Haraka

// node builtins


// Haraka modules



// External NPM modules

// - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -
function register() {
  this.inherits('@tarakamail/plugin-redis')

  this.loadConfig()

  this.registerHook('init_master', 'init_redis_plugin')
  this.registerHook('init_child', 'init_redis_plugin')
}

// - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -
function loadConfig() {
  this.cfg = this.config.get(
    'greylist.ini',
    {
      booleans: ['+skip.dnswlorg', '-skip.mailspikewl'],
    },
    () => {
      this.loadConfig()
    },
  )

  this.mergeRedisIni()
  this.loadConfigLists()
}

// Load various configuration lists
function loadConfigLists() {
  this.whitelist = {}
  this.list = {}

  const loadList = (type, fileName) => {
    this.whitelist[type] = {}

    // A partial/freshly-installed cfg may not have this section at all.
    const list = Object.keys(this.cfg[fileName] || {})

    // toLower when loading spends a fraction of a second at load time
    // to save millions of seconds during run time.
    for (const element of list) {
      this.whitelist[type][element.toLowerCase()] = true
    }
    this.logdebug(
      `whitelist {${type}} loaded from ${fileName} with ${list.length} entries`,
    )
  }

  const loadIpList = (type, fileName) => {
    this.whitelist[type] = []

    const list = Object.keys(this.cfg[fileName] || {})

    for (const element of list) {
      try {
        let addr = element
        if (addr.match(/\/\d+$/)) {
          addr = ipaddr.parseCIDR(addr)
        } else {
          addr = ipaddr.parseCIDR(`${addr}${net.isIPv6(addr) ? '/128' : '/32'}`)
        }

        this.whitelist[type].push(addr)
      } catch (ignore) {}
    }

    this.logdebug(
      `whitelist {${type}} loaded from ${fileName} with ${this.whitelist[type].length} entries`,
    )
  }

  const loadConfigList = (type, fileName) => {
    this.list[type] = Object.keys(this.cfg[fileName] || {})

    this.logdebug(
      `list {${type}} loaded from ${fileName} with ${this.list[type].length} entries`,
    )
  }

  loadList('mail', 'envelope_whitelist')
  loadList('rcpt', 'recipient_whitelist')
  loadIpList('ip', 'ip_whitelist')

  loadConfigList('dyndom', 'special_dynamic_domains')
}

// - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -
function shutdown() {
  if (this.db) this.db.quit()
}

// - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -

// We check for IP and envelope whitelist
function hookMail(next, connection, params) {
  if (!connection.transaction) return next()

  const mailFrom = params[0]

  // whitelist checks
  if (this.ipInList(connection.remote.ip)) {
    this.loginfo(connection, 'Connecting IP was whitelisted via config')
    connection.transaction.results.add(this, { skip: 'config-whitelist(ip)' })
  } else if (this.addrInList('mail', mailFrom.address.toLowerCase())) {
    this.loginfo(connection, 'Envelope was whitelisted via config')
    connection.transaction.results.add(this, {
      skip: 'config-whitelist(envelope)',
    })
  } else {
    const whySkip = this.processSkipRules(connection)

    if (whySkip) {
      this.loginfo(
        connection,
        `Requested to skip the GL because skip rule matched: ${whySkip}`,
      )
      connection.transaction.results.add(this, {
        skip: `requested(${whySkip})`,
      })
    }
  }

  next()
}

//
async function hookRcptOk(next, connection, rcpt) {
  if (this.shouldSkipCheck(connection)) return next()
  if (this.wasWhitelistedInSession(connection)) {
    this.logdebug(connection, 'host already whitelisted in this session')
    return next()
  }

  const ctr = connection.transaction.results

  // check rcpt in whitelist (email & domain)
  if (this.addrInList('rcpt', rcpt.address.toLowerCase())) {
    this.loginfo(connection, 'RCPT was whitelisted via config')
    ctr.add(this, { skip: 'config-whitelist(recipient)' })
    return next()
  }

  try {
    const whiteRec = await this.checkAndUpdateWhite(connection)

    if (whiteRec) {
      this.logdebug(connection, 'host in WHITE zone')
      ctr.add(this, { pass: 'whitelisted' })
      ctr.push(this, { stats: { rcpt: whiteRec }, stage: 'rcpt' })
      return next()
    }

    try {
      const whitePromoRec = await this.processTuple(
        connection,
        connection.transaction.mailFrom.address,
        rcpt.address,
      )

      if (!whitePromoRec) {
        ctr.add(this, {
          fail: 'greylisted',
          stage: 'rcpt',
        })
        this.invokeOutcomeCb(next, false)
      } else {
        this.loginfo(connection, 'host has been promoted to WHITE zone')
        ctr.add(this, {
          pass: 'whitelisted',
          stats: whitePromoRec,
          stage: 'rcpt',
        })
        ctr.add(this, {
          pass: 'whitelisted',
        })
        this.invokeOutcomeCb(next, true)
      }
    } catch (err2) {
      if (err2 instanceof Error && err2.notanerror) {
        this.logdebug(connection, 'host in GREY zone')

        ctr.add(this, {
          fail: 'greylisted',
        })
        ctr.push(this, {
          stats: {
            rcpt: err2.record,
          },
          stage: 'rcpt',
        })

        return this.invokeOutcomeCb(next, false)
      }

      throw err2
    }
  } catch (err) {
    this.logerror(connection, `Got error: ${util.inspect(err)}`)
    return next(
      DENYSOFT,
      DSN.secUnspecified(
        'Backend failure. Please, retry later or contact our support.',
      ),
    )
  }
}

// - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -

// Main GL engine that accepts tuple and returns matched record or a rejection.
async function processTuple(connection, sender, rcpt) {
  const key = this.craftGreyKey(connection, sender, rcpt)
  if (!key) return

  const record = await this.dbLookup(key)

  this.logdebug(connection, `got record: ${util.inspect(record)}`)

  // { created: TS, updated: TS, lifetime: TTL, tried: Integer }
  const now = Date.now() / 1000

  if (
    record &&
    record.created + this.cfg.period.black < now &&
    record.created + record.lifetime >= now
  ) {
    // Host passed greylisting
    return await this.promoteToWhite(connection, record)
  }

  const createdRecord = await this.updateGrey(key, !record)
  const err = new Error('in black zone')
  err.record = createdRecord || record
  err.notanerror = true
  throw err
}

// Checks if host is _white_. Updates stats if so.
async function checkAndUpdateWhite(connection) {
  const key = this.craftWhiteKey(connection)

  const record = await this.dbLookup(key)

  if (record) {
    if (record.updated + record.lifetime - 2 < Date.now() / 1000) {
      // race "prevention".
      this.logerror(connection, 'Mischief! Race condition triggered.')
      throw new Error('drunkard')
    }

    return await this.updateWhiteRecord(key, record)
  }

  return false
}

// invokes next() depending on outcome param
function invokeOutcomeCb(next, isWhitelisted) {
  if (isWhitelisted) return next()

  next(DENYSOFT, DSN.secUnauthorized(this.cfg.main.text || '', '451'))
}

// Should we skip greylisting invokation altogether?
function shouldSkipCheck(connection) {
  if (!connection.transaction) return true

  const ctr = connection.transaction.results

  if (connection.relaying) {
    this.logdebug(connection, 'skipping GL for relaying host')
    ctr.add(this, {
      skip: 'relaying',
    })
    return true
  }

  if (connection.remote?.isPrivate) {
    connection.logdebug(this, `skipping private IP: ${connection.remote.ip}`)
    ctr.add(this, {
      skip: 'private-ip',
    })
    return true
  }

  if (ctr) {
    if (ctr.has(this, 'skip', /^config-whitelist/)) {
      this.loginfo(connection, 'skipping GL for host whitelisted in config')
      return true
    }
    if (ctr.has(this, 'skip', /^requested/)) {
      this.loginfo(connection, 'skipping GL because was asked to previously')
      return true
    }
  }

  return false
}

// Was whitelisted previously in this session
function wasWhitelistedInSession(connection) {
  if (!connection?.transaction?.results) return false
  return connection.transaction.results.has(this, 'pass', 'whitelisted')
}

function processSkipRules(connection) {
  const cr = connection.results

  const skipCfg = this.cfg.skip
  if (skipCfg) {
    if (
      skipCfg.dnswlorg &&
      cr.has('dnswl.org', 'pass', /^list\.dnswl\.org\([123]\)$/)
    ) {
      return 'dnswl.org(MED)'
    }

    if (
      skipCfg.mailspikewl &&
      cr.has('dnswl.org', 'pass', /^wl\.mailspike\.net\((1[7-9]|20)\)$/)
    ) {
      return 'mailspike(H2)'
    }
  }

  return ''
}

// - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -

// Escape components before joining with ':' so that distinct tuples
// cannot alias to the same Redis key. We escape '%' first (the escape
// char) and then ':' (the delimiter); decoding is unambiguous.
// Most addresses pass through unchanged — only ':' and '%' get rewritten,
// so keys remain greppable in Redis for ops debugging.
function encodeComponent(s) {
  return String(s).replace(/%/g, '%25').replace(/:/g, '%3a')
}

// Build greylist DB key (originally, a "tuple") of supplied params.
// When _to_ is false, we craft +sender+ key
// When _to_ is String, we craft +rcpt+ key
function craftGreyKey(connection, from, to) {
  const craftedHostId = this.craftHostid(connection)
  if (!craftedHostId) return null

  let key = `grey:${encodeComponent(craftedHostId)}:${encodeComponent(from || '<>')}`
  if (to != undefined) {
    key += `:${encodeComponent(to || '<>')}`
  }
  return key
}

// Build white DB key off supplied params.
function craftWhiteKey(connection) {
  return `white:${encodeComponent(this.craftHostid(connection))}`
}

// Return so-called +hostid+.
function craftHostid(connection) {
  const { transaction, remote } = connection ?? {}
  if (!transaction || !remote) return null

  if (transaction.notes?.greylist?.hostid) {
    return transaction.notes.greylist.hostid // "caching"
  }

  const chsit = (value, reason) => {
    // cache the return value
    if (!value) this.logdebug(connection, `hostid set to IP: ${reason}`)

    transaction.results.add(this, {
      hostidType: value ? 'domain' : 'ip',
      rdns: value || remote.ip,
      msg: reason,
    }) // !don't move me.

    value = value || remote.ip

    return ((transaction.notes.greylist =
      transaction.notes.greylist || {}).hostid = value)
  }

  // no rDNS . FIXME: use fcrdns results
  if (!remote.host || ['Unknown', 'DNSERROR'].includes(remote.host))
    return chsit(null, 'no rDNS info for this host')

  remote.host = remote.host.replace(/\.$/, '') // strip ending dot, just in case

  const fcrdns = connection.results.get('fcrdns')
  if (!fcrdns) {
    this.logwarn(connection, 'No FcrDNS plugin results, fix this.')
    return chsit(null, 'no FcrDNS plugin results')
  }

  if (!connection.results.has('fcrdns', 'pass', 'fcrdns'))
    // FcrDNS failed
    return chsit(null, 'FcrDNS failed')

  if (connection.results.get('fcrdns').ptrNames.length > 1)
    // multiple PTR returned
    return chsit(null, 'multiple PTR returned')

  if (connection.results.has('fcrdns', 'fail', /^isGeneric/))
    // generic/dynamic rDNS record
    return chsit(null, 'rDNS is a generic record')

  if (connection.results.has('fcrdns', 'fail', /^validTld/))
    // invalid org domain in rDNS
    return chsit(null, 'invalid org domain in rDNS')

  // strip first label up until the tld boundary.
  const decoupled = tlds.splitHostname(remote.host, 3)
  const vardom = decoupled[0] // "variable" portion of domain
  const dom = decoupled[1] // "static" portion of domain

  // we check for special cases where rdns looks custom/static, but really is dynamic
  const specialCaseInfo = this.checkRdnsForSpecialCases(remote.host)
  if (specialCaseInfo) return chsit(null, specialCaseInfo.why)

  let strippedDom = dom

  if (vardom) {
    // check for decimal IP in rDNS
    if (vardom.match(String(netUtils.ipToLong(remote.ip))))
      return chsit(null, 'decimal IP')

    // craft the +hostid+
    const label = vardom.split('.').slice(1).join('.')
    if (label) strippedDom = `${label}.${strippedDom}`
  }

  return chsit(strippedDom)
}

// - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -

// Retrieve _grey_ record
// not implemented
async function retrieveGrey(rcptKey, senderKey) {
  const multi = this.db.multi()

  multi.hGetAll(rcptKey)
  multi.hGetAll(senderKey)

  try {
    const result = await multi.exec()
    return result
  } catch (err) {
    this.lognotice(`DB error: ${util.inspect(err)}`)
    err.what = 'db_error'
    throw err
  }
}

// Update or create _grey_ record
async function updateGrey(key, create) {
  const multi = this.db.multi()

  const tsNow = Math.round(Date.now() / 1000)
  let newRecord

  if (create) {
    const lifetime = this.cfg.period.grey
    newRecord = {
      created: tsNow,
      updated: tsNow,
      lifetime,
      tried: 1,
    }

    multi.hSet(key, newRecord)
    multi.expire(key, lifetime)
  } else {
    multi.hIncrBy(key, 'tried', 1)
    multi.hSet(key, {
      updated: tsNow,
    })
  }

  try {
    await multi.exec()
    return create ? newRecord : false
  } catch (err) {
    this.lognotice(`DB error: ${util.inspect(err)}`)
    err.what = 'db_error'
    throw err
  }
}

// Promote _grey_ record to _white_.
async function promoteToWhite(connection, greyRec) {
  const tsNow = Math.round(Date.now() / 1000)
  const whiteTtl = this.cfg.period.white

  // { first_connect: TS, whitelisted: TS, updated: TS, lifetime: TTL, tried: Integer, tried_when_greylisted: Integer }
  const whiteRec = {
    firstConnect: greyRec.created,
    whitelisted: tsNow,
    updated: tsNow,
    lifetime: whiteTtl,
    triedWhenGreylisted: greyRec.tried,
    tried: 1,
  }

  const whiteKey = this.craftWhiteKey(connection)
  if (!whiteKey) return

  try {
    await this.db.hSet(whiteKey, whiteRec)
    const result = await this.db.expire(whiteKey, whiteTtl)
    return result
  } catch (err) {
    this.lognotice(`DB error: ${util.inspect(err)}`)
    err.what = 'db_error'
    throw err
  }
}

// Update _white_ record
async function updateWhiteRecord(key, record) {
  const multi = this.db.multi()
  const tsNow = Math.round(Date.now() / 1000)

  // { first_connect: TS, whitelisted: TS, updated: TS, lifetime: TTL, tried: Integer, tried_when_greylisted: Integer }
  multi.hIncrBy(key, 'tried', 1)
  multi.hSet(key, {
    updated: tsNow,
  })
  multi.expire(key, record.lifetime)

  try {
    const result = await multi.exec()
    return result
  } catch (err) {
    this.lognotice(`DB error: ${util.inspect(err)}`)
    err.what = 'db_error'
    throw err
  }
}

// - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -

async function dbLookup(key) {
  const numVals = [
    'created',
    'updated',
    'lifetime',
    'tried',
    'first_connect',
    'whitelisted',
    'tried_when_greylisted',
  ]

  try {
    const result = await this.db.hGetAll(key)

    // node-redis v4 returns {} (not null) for a missing hash; the rest of
    // the engine relies on a falsy "no record" value.
    if (!result || Object.keys(result).length === 0) return null

    // groom known-to-be numeric values
    for (const kk of numVals) {
      if (result[kk] !== undefined) {
        result[kk] = Number(result[kk])
      }
    }
    return result
  } catch (err) {
    this.lognotice(`DB error: ${util.inspect(err)}`, key)
    throw err
  }
}

// - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -
function addrInList(type, address) {
  if (!this.whitelist[type]) {
    this.logwarn(`List not defined: ${type}`)
    return false
  }

  if (this.whitelist[type][address]) {
    return true
  }

  try {
    const addr = new Address(address)
    return !!this.whitelist[type][addr.host]
  } catch (ignore) {
    return false
  }
}

function ipInList(ip) {
  const ipobj = ipaddr.parse(ip)

  const list = this.whitelist.ip

  for (const element of list) {
    try {
      if (ipobj.match(element)) {
        return true
      }
    } catch (ignore) {}
  }

  return false
}

// Match patterns in the list against (end of) domain
function domainInList(listName, domain) {
  const list = this.list[listName]

  if (!list) {
    this.logwarn(`List not defined: ${listName}`)
    return false
  }

  for (const element of list) {
    if (domain.length - domain.lastIndexOf(element) == element.length)
      return true
  }

  return false
}

// Check for special rDNS cases
// @return {type: 'dynamic'} if rnds is dynamic (hostid should be IP)
function checkRdnsForSpecialCases(domain) {
  // ptr for these is in fact dynamic
  if (this.domainInList('dyndom', domain))
    return {
      type: 'dynamic',
      why: 'rDNS considered dynamic: listed in dynamic.domains config list',
    }

  return false
}

export { addrInList, checkAndUpdateWhite, checkRdnsForSpecialCases, craftGreyKey, craftHostid, craftWhiteKey, dbLookup, domainInList, hookMail, hookRcptOk, invokeOutcomeCb, ipInList, loadConfig, loadConfigLists, processSkipRules, processTuple, promoteToWhite, register, retrieveGrey, shouldSkipCheck, shutdown, updateGrey, updateWhiteRecord, wasWhitelistedInSession }

const plugin = { addrInList, checkAndUpdateWhite, checkRdnsForSpecialCases, craftGreyKey, craftHostid, craftWhiteKey, dbLookup, domainInList, hookMail, hookRcptOk, invokeOutcomeCb, ipInList, loadConfig, loadConfigLists, processSkipRules, processTuple, promoteToWhite, register, retrieveGrey, shouldSkipCheck, shutdown, updateGrey, updateWhiteRecord, wasWhitelistedInSession }
export default plugin
