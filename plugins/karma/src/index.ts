import constants from '@tarakamail/core/constants'
import * as redis from 'redis'

// karma - reward good and penalize bad mail senders


const phasePrefixes = ['connect', 'helo', 'mail_from', 'rcpt_to', 'data']

// award/todo keys come from config files (snake_case); notes and result
// properties they point at are our identifiers (camelCase). Phase-prefixed
// note names (e.g. rcpt_to.qmd) are stored as literal dotted keys.
const toCamelCase = (value) =>
  typeof value !== 'string'
    ? value
    : value.replace(/_+([A-Za-z0-9])/g, (_match, character) =>
        character.toUpperCase(),
      )

function register() {
  this.inherits('@tarakamail/plugin-redis')

  // set up defaults
  this.denyHooks = [
    'unrecognized_command',
    'helo',
    'data',
    'data_post',
    'queue',
    'queue_outbound',
  ]
  this.denyExcludeHooks = ['rcpt_to', 'queue', 'queue_outbound']
  this.denyExcludePlugins = [
    'access',
    'helo.checks',
    'headers',
    'spamassassin',
    'mail_from.is_resolvable',
    'clamd',
    'tls',
  ]

  this.loadKarmaIni()

  this.registerHook('init_master', 'init_redis_plugin')
  this.registerHook('init_child', 'init_redis_plugin')

  this.registerHook('connect_init', 'results_init')
  this.registerHook('connect_init', 'ip_history_from_redis')
}

function loadKarmaIni() {
  this.cfg = this.config.get(
    'karma.ini',
    {
      booleans: ['+asn.enable'],
    },
    () => this.loadKarmaIni(),
  )

  this.mergeRedisIni()

  const cfg = this.cfg
  if (cfg.deny?.hooks) this.denyHooks = this.stringToArray(cfg.deny.hooks)

  const e = cfg.denyExcludes
  if (e?.hooks) this.denyExcludeHooks = this.stringToArray(e.hooks)
  if (e?.plugins) this.denyExcludePlugins = this.stringToArray(e.plugins)

  if (cfg.resultAwards) this.preparseResultAwards()

  this.rspamdDenyAsns = cfg.rspamdDeny?.asn ?? cfg.greylist?.asn ?? []

  if (!cfg.redis) cfg.redis = {}
  if (!cfg.redis.host && cfg.redis.serverIp) {
    cfg.redis.host = cfg.redis.serverIp // backwards compat
  }
  if (!cfg.redis.port && cfg.redis.serverPort) {
    cfg.redis.port = cfg.redis.serverPort // backwards compat
  }
}

async function resultsInit(next, connection) {
  if (this.shouldWeSkip(connection)) {
    connection.logdebug(this, 'skipping')
    return next()
  }

  if (connection.results.get('karma')) {
    connection.logerror(this, 'this should never happen')
    return next() // init once per connection
  }

  if (this.cfg.awards) {
    // todo is a list of connection/transaction awards to 'watch' for.
    // When discovered, apply the awards value
    const todo = {}
    for (const key in this.cfg.awards) {
      todo[key] = this.cfg.awards[key].toString()
    }
    connection.results.add(this, { score: 0, todo })
  } else {
    connection.results.add(this, { score: 0 })
  }

  if (!connection.server.notes.redis) {
    connection.logerror(this, 'karma requires the redis plugin')
    return next()
  }

  if (!this.resultAwards) return next() // not configured

  if (connection.notes.redis) {
    connection.logdebug(this, `redis already subscribed`)
    return next() // another plugin has already called this.
  }

  connection.notes.redis = redis.createClient(this.redisCfg.pubsub)
  connection.notes.redis.on('error', (err) => {
    connection.logerror(this, err.message)
  })
  await connection.notes.redis.connect()

  const pattern = this.getRedisSubChannel(connection)
  connection.notes.redis.pSubscribe(pattern, (message) => {
    this.checkResult(connection, message)
  })

  next()
}

function preparseResultAwards() {
  if (!this.resultAwards) this.resultAwards = {}

  const cra = this.cfg.resultAwards
  // arrange results for rapid traversal by check_result() :
  // ex: karma.result_awards.clamd.fail = { .... }
  for (const anum of Object.keys(cra)) {
    const [piName, prop, operator, value, award, reason, resolv] =
      cra[anum].split(/(?:\s*\|\s*)/)

    const ra = this.resultAwards

    if (!ra[piName]) ra[piName] = {}

    if (!ra[piName][prop]) ra[piName][prop] = []

    ra[piName][prop].push({
      id: anum,
      plugin: piName,
      operator,
      value,
      award,
      reason,
      resolv,
    })
  }
}

function checkResult(connection, message) {
  // {"plugin":"karma","result":{"fail":"spamassassin.hits"}}
  // {"plugin":"geoip","result":{"country":"CN"}}

  let m
  try {
    m = JSON.parse(message)
  } catch (err) {
    connection.logerror(this, `invalid pubsub payload: ${err.message}`)
    return
  }
  if (!m || typeof m !== 'object' || typeof m.plugin !== 'string') return
  if (!m.result || typeof m.result !== 'object') return

  if (m.result.asn) {
    this.checkResultAsn(m.result.asn, connection)
  }
  if (!this.resultAwards[m.plugin]) return // no awards for plugin

  for (const r of Object.keys(m.result)) {
    if (r === 'emit') continue // r: pass, fail, skip, err, ...

    const piProp = this.resultAwards[m.plugin][r]
    if (!piProp) continue // no award for this plugin property

    const thisResult = m.result[r]
    // ignore empty arrays, objects, and strings
    if (Array.isArray(thisResult) && thisResult.length === 0) continue
    if (typeof thisResult === 'object' && !Object.keys(thisResult).length) {
      continue
    }
    if (typeof thisResult === 'string' && !thisResult) continue // empty

    // do any award conditions match this result?
    for (const thisAward of piProp) {
      // { id: '011', operator: 'equals', value: 'all_bad', award: '-2'}
      const thisResArr = this.resultAsArray(thisResult)
      switch (thisAward.operator) {
        case 'eq':
        case 'equal':
        case 'equals':
          this.checkResultEqual(thisResArr, thisAward, connection)
          break
        case 'match':
          this.checkResultMatch(thisResArr, thisAward, connection)
          break
        case 'lt':
          this.checkResultLt(thisResArr, thisAward, connection)
          break
        case 'gt':
          this.checkResultGt(thisResArr, thisAward, connection)
          break
        case 'length':
          this.checkResultLength(thisResArr, thisAward, connection)
          break
      }
    }
  }
}

function resultAsArray(result) {
  if (typeof result === 'string') return [result]
  if (typeof result === 'number') return [result]
  if (typeof result === 'boolean') return [result]
  if (Array.isArray(result)) return result
  if (typeof result === 'object') return Object.values(result)
  this.loginfo(`what format is result: ${result}`)
  return result
}

function checkResultAsn(asn, conn) {
  if (!this.cfg.asnAwards) return
  if (!this.cfg.asnAwards[asn]) return

  conn.results.incr(this, { score: this.cfg.asnAwards[asn] })
  conn.results.push(this, { fail: 'asn_awards' })
}

function checkResultLt(thisResult, thisAward, conn) {
  for (const element of thisResult) {
    const tr = parseFloat(element)
    if (tr >= parseFloat(thisAward.value)) continue
    if (conn.results.has('karma', 'awards', thisAward.id)) continue

    conn.results.incr(this, { score: thisAward.award })
    conn.results.push(this, { awards: thisAward.id })
  }
}

function checkResultGt(thisResult, thisAward, conn) {
  for (const element of thisResult) {
    const tr = parseFloat(element)
    if (tr <= parseFloat(thisAward.value)) continue
    if (conn.results.has('karma', 'awards', thisAward.id)) continue

    conn.results.incr(this, { score: thisAward.award })
    conn.results.push(this, { awards: thisAward.id })
  }
}

function checkResultEqual(thisResult, thisAward, conn) {
  for (const element of thisResult) {
    if (thisAward.value === 'true') {
      if (!element) continue
    } else {
      if (element != thisAward.value) continue
    }
    if (!/auth/.test(thisAward.plugin)) {
      // only auth attempts are scored > 1x
      if (conn.results.has('karma', 'awards', thisAward.id)) continue
    }

    conn.results.incr(this, { score: thisAward.award })
    conn.results.push(this, { awards: thisAward.id })
  }
}

function checkResultMatch(thisResult, thisAward, conn) {
  let re
  try {
    re = new RegExp(thisAward.value, 'i')
  } catch {
    conn.results.add(this, { err: `invalid regex: ${thisAward.value}` })
    return
  }

  for (const element of thisResult) {
    if (!re.test(element)) continue
    if (conn.results.has('karma', 'awards', thisAward.id)) continue

    conn.results.incr(this, { score: thisAward.award })
    conn.results.push(this, { awards: thisAward.id })
  }
}

function checkResultLength(thisResult, thisAward, conn) {
  const [operator, qty] = thisAward.value.split(/\s+/)
  const len = thisResult.length
  const threshold = parseFloat(qty)

  switch (operator) {
    case 'eq':
    case 'equal':
    case 'equals':
      if (len !== threshold) return
      break
    case 'gt':
      if (len <= threshold) return
      break
    case 'lt':
      if (len >= threshold) return
      break
    default:
      conn.results.add(this, { err: `invalid operator: ${operator}` })
      return
  }

  if (conn.results.has('karma', 'awards', thisAward.id)) return

  conn.results.incr(this, { score: thisAward.award })
  conn.results.push(this, { awards: thisAward.id })
}

function checkResultExists(thisResult, thisAward, conn) {
  for (const _r of thisResult) {
    const [operator] = thisAward.value.split(/\s+/)

    switch (operator) {
      case 'any':
      case '':
        break
      default:
        conn.results.add(this, { err: `invalid operator: ${operator}` })
        continue
    }

    conn.results.incr(this, { score: thisAward.award })
    conn.results.push(this, { awards: thisAward.id })
  }
}

function applyTarpit(connection, hook, score, next) {
  if (!this.cfg.tarpit) return next() // tarpit disabled in config

  // If tarpit is enabled on the reset_transaction hook, Haraka doesn't
  // wait. Then bad things happen, like a Haraka crash.
  if (['reset_transaction', 'queue'].includes(hook)) return next()

  // no delay for senders with good karma
  const k = connection.results.get('karma')
  if (score === undefined) score = parseFloat(k.score)
  if (score >= 0) return next()

  // how long to delay?
  const delay = this.tarpitDelay(score, connection, hook, k)
  if (!delay) return next()

  connection.logdebug(this, `tarpitting ${hook} for ${delay}s`)
  setTimeout(() => {
    connection.logdebug(this, `tarpit ${hook} end`)
    next()
  }, delay * 1000)
}

function tarpitDelay(score, connection, hook, k) {
  if (this.cfg.tarpit.delay && parseFloat(this.cfg.tarpit.delay)) {
    connection.logdebug(this, 'static tarpit')
    return parseFloat(this.cfg.tarpit.delay)
  }

  const delay = score * -1 // progressive tarpit

  // detect roaming users based on MSA ports that require auth
  if (
    [587, 465].includes(connection.local.port) &&
    ['ehlo', 'connect'].includes(hook)
  ) {
    return this.tarpitDelayMsa(connection, delay, k)
  }

  const max = this.cfg.tarpit.max || 5
  if (delay > max) {
    connection.logdebug(this, `tarpit capped to: ${max}`)
    return max
  }

  return delay
}

function tarpitDelayMsa(connection, delay, k) {
  const trg = 'tarpit reduced for good'

  delay = parseFloat(delay)

  // Reduce delay for good history
  const history = (k.good || 0) - (k.bad || 0)
  if (history > 0) {
    delay = delay - 2
    connection.logdebug(this, `${trg} history: ${delay}`)
  }

  // Reduce delay for good ASN history
  let asn = connection.results.get('asn')
  if (!asn) asn = connection.results.get('geoip')
  if (asn?.asn && asn.asnScore > 0) {
    connection.logdebug(this, `${trg} neighbors: ${delay}`)
    delay = delay - 2
  }

  const max = this.cfg.tarpit.maxMsa || 2
  if (delay > max) {
    connection.logdebug(this, `tarpit capped at: ${delay}`)
    delay = max
  }

  return delay
}

function shouldWeSkip(connection) {
  if (connection.remote?.isPrivate) return true
  if (connection.notes?.disableKarma) return true
  return false
}

function shouldRspamdDeny(connection) {
  // check connection's ASN is in the configured list
  const cr = connection.results
  const asn = cr.get('asn')?.asn ?? cr.get('geoip')?.asn
  if (!this.rspamdDenyAsns.includes(String(asn))) return false

  // check SpamAssassin score exceeds configured threshold
  const saScore = parseFloat(
    connection.transaction?.results?.get('spamassassin')?.hits ?? 0,
  )
  const saThreshold = parseFloat(this.cfg.rspamdDeny?.spamassassinScore ?? 5)
  if (saScore >= saThreshold) return true // SA & rspamd agree

  const gGroups = connection.transaction.header.get('X-Google-Group-Id')
  const imgOnly = connection.transaction.header
    .get('content-type')
    ?.startsWith('multipart/related')
  if (gGroups && imgOnly) return true

  return false
}

function shouldWeDeny(next, connection, hook) {
  const r = connection.results.get('karma')
  if (!r) return next()

  this.checkAwards(connection) // update awards first

  const score = parseFloat(r.score)
  if (isNaN(score)) {
    connection.logerror(this, 'score is NaN')
    connection.results.add(this, { score: 0 })
    return next()
  }

  let negativeLimit = -5
  if (this.cfg.thresholds && this.cfg.thresholds.negative) {
    negativeLimit = parseFloat(this.cfg.thresholds.negative)
  }

  if (score > negativeLimit) {
    return this.applyTarpit(connection, hook, score, next)
  }
  if (!this.denyHooks.includes(hook)) {
    return this.applyTarpit(connection, hook, score, next)
  }

  let rejectMsg = this.cfg.deny?.message ?? `very bad karma score: ${score}`

  if (/\{/.test(rejectMsg)) {
    rejectMsg = rejectMsg.replace(/\{score\}/, score)
    rejectMsg = rejectMsg.replace(/\{uuid\}/, connection.uuid)
  }

  const denyRc = r.denyRc ?? constants.DENY

  return this.applyTarpit(connection, hook, score, () => {
    next(denyRc, rejectMsg)
  })
}

function hookDeny(next, connection, params) {
  if (this.shouldWeSkip(connection)) return next()

  const [piRc, , piName, , , piHook] = params

  // exceptions, whose 'DENY' should not be captured
  if (piName) {
    if (piName === 'karma') return next()
    if (this.denyExcludePlugins.includes(piName)) return next()
    if (piName === 'rspamd' && this.shouldRspamdDeny(connection))
      return next()
  }
  if (piHook && this.denyExcludeHooks.includes(piHook)) return next()

  if (!connection.results) return next(constants.OK) // resume the connection

  // intercept any other denials
  connection.results.add(this, { msg: `deny: ${piName}` })
  connection.results.incr(this, { score: -2 })

  // Remember the worst-severity intercepted code so a later karma-issued
  // deny doesn't escalate a soft reject (e.g. rspamd greylist) to a hard
  // reject.
  this.trackInterceptedRc(connection, piRc)

  next(constants.OK) // resume the connection
}

function trackInterceptedRc(connection, piRc) {
  const k = connection.results.get('karma')
  if (!k) return

  if (piRc === constants.DENY || piRc === constants.DENYDISCONNECT) {
    connection.results.add(this, { denyRc: constants.DENY })
    return
  }

  if (
    (piRc === constants.DENYSOFT || piRc === constants.DENYSOFTDISCONNECT) &&
    k.denyRc !== constants.DENY
  ) {
    connection.results.add(this, { denyRc: constants.DENYSOFT })
  }
}

function hookConnect(next, connection) {
  if (this.shouldWeSkip(connection)) return next()

  const asnkey = this.getAsnKey(connection)
  if (asnkey) {
    this.checkAsn(connection, asnkey)
  }
  this.shouldWeDeny(next, connection, 'connect')
}

function hookHelo(next, connection) {
  if (this.shouldWeSkip(connection)) return next()

  this.shouldWeDeny(next, connection, 'helo')
}

function hookEhlo(next, connection) {
  if (this.shouldWeSkip(connection)) return next()

  this.shouldWeDeny(next, connection, 'ehlo')
}

function hookVrfy(next, connection) {
  if (this.shouldWeSkip(connection)) return next()

  this.shouldWeDeny(next, connection, 'vrfy')
}

function hookNoop(next, connection) {
  if (this.shouldWeSkip(connection)) return next()

  this.shouldWeDeny(next, connection, 'noop')
}

function hookData(next, connection) {
  if (this.shouldWeSkip(connection)) return next()

  this.shouldWeDeny(next, connection, 'data')
}

function hookQueue(next, connection) {
  if (this.shouldWeSkip(connection)) return next()

  this.shouldWeDeny(next, connection, 'queue')
}

function hookQueueOutbound(next, connection) {
  if (this.shouldWeSkip(connection)) return next()

  this.shouldWeDeny(next, connection, 'queue_outbound')
}

function hookResetTransaction(next, connection) {
  if (this.shouldWeSkip(connection)) return next()

  connection.results.add(this, { emit: true })
  this.shouldWeDeny(next, connection, 'reset_transaction')
}

function hookUnrecognizedCommand(next, connection, params) {
  if (this.shouldWeSkip(connection)) return next()

  // in case karma is in config/plugins before tls
  if (params[0].toUpperCase() === 'STARTTLS') return next()

  // in case karma is in config/plugins before AUTH plugin(s)
  if (connection.notes.authenticating) return next()

  connection.results.incr(this, { score: -1 })
  connection.results.add(this, { fail: `cmd:(${params})` })

  return this.shouldWeDeny(next, connection, 'unrecognized_command')
}

async function ipHistoryFromRedis(next, connection) {
  if (this.shouldWeSkip(connection)) return next()

  const expire = (this.cfg.redis.expireDays || 60) * 86400 // to days
  const dbkey = `karma|${connection.remote.ip}`

  // redis plugin is emitting errors, no need to here
  if (!this.db) return next()

  try {
    const dbr = await this.db.hGetAll(dbkey)

    if (!dbr || Object.keys(dbr).length === 0) {
      this.initIp(dbkey, connection.remote.ip, expire)
      return next()
    }

    this.db
      .multi()
      .hIncrBy(dbkey, 'connections', 1) // increment total conn
      .expire(dbkey, expire) // extend expiration
      .exec()
      .catch((err) => {
        connection.results.add(this, { err })
      })

    const results = {
      good: dbr.good,
      bad: dbr.bad,
      connections: dbr.connections,
      history: Number(dbr.good || 0) - Number(dbr.bad || 0),
      emit: true,
    }

    // Careful: don't become self-fulfilling prophecy.
    if (Number(dbr.good || 0) > 5 && Number(dbr.bad || 0) === 0) {
      results.pass = 'all_good'
    }
    if (Number(dbr.bad || 0) > 5 && Number(dbr.good || 0) === 0) {
      results.fail = 'all_bad'
    }

    connection.results.add(this, results)

    this.checkAwards(connection)
    next()
  } catch (err) {
    connection.results.add(this, { err })
    next()
  }
}

function hookMail(next, connection, params) {
  if (this.shouldWeSkip(connection)) return next()

  this.checkSpammyTld(params[0], connection)

  // look for invalid (RFC 5321,(2)821) space in envelope from
  const fullFrom = connection.currentLine
  if (fullFrom.toUpperCase().substring(0, 11) !== 'MAIL FROM:<') {
    connection.loginfo(this, `RFC ignorant env addr format: ${fullFrom}`)
    connection.results.add(this, { fail: 'rfc5321.MailFrom' })
  }

  // apply TLS awards (if defined)
  if (this.cfg.tls !== undefined) {
    if (this.cfg.tls.set && connection.tls.enabled) {
      connection.results.incr(this, { score: this.cfg.tls.set })
    }
    if (this.cfg.tls.unset && !connection.tls.enabled) {
      connection.results.incr(this, { score: this.cfg.tls.unset })
    }
  }

  return this.shouldWeDeny(next, connection, 'mail')
}

function hookRcpt(next, connection, params) {
  if (this.shouldWeSkip(connection)) return next()

  const rcpt = params[0]

  // hook_rcpt    catches recipients that no rcpt_to plugin permitted
  // hook_rcpt_ok catches accepted recipients

  // odds of from_user=rcpt_user in ham: < 1%, in spam > 40%
  // 2015-05 30-day sample: 84% spam correlation
  if (connection?.transaction?.mailFrom?.user === rcpt.user) {
    connection.results.add(this, { fail: 'env_user_match' })
  }

  this.checkSyntaxRcptto(connection)

  connection.results.add(this, { fail: 'rcpt_to' })

  return this.shouldWeDeny(next, connection, 'rcpt')
}

function hookRcptOk(next, connection, rcpt) {
  if (this.shouldWeSkip(connection)) return next()

  const txn = connection.transaction
  if (txn && txn.mailFrom && txn.mailFrom.user === rcpt.user) {
    connection.results.add(this, { fail: 'env_user_match' })
  }

  this.checkSyntaxRcptto(connection)

  return this.shouldWeDeny(next, connection, 'rcpt')
}

function hookDataPost(next, connection) {
  // goal: prevent delivery of spam before queue

  if (this.shouldWeSkip(connection)) return next()

  /*
  This should not be a default due to highly probability of false positives,
  but I've found it extremely effective against a recent (most of 2024) spam
  campaign that Gmail apparently has no interest in stopping.
  if (connection.transaction.header.get_decoded('subject').match(/\p{Emoji}/gu)) {
    connection.results.add(this, { msg: 'subject_contains_emoji' })
    if (connection.transaction.mail_from.host === 'gmail.com') {
      connection.results.incr(this, { score: -10 })
      connection.results.add(this, { msg: 'emoji_from_gmail' })
    }
  }
  */

  this.checkAwards(connection) // update awards

  const results = connection.results.collate(this)
  connection.logdebug(this, `adding header: ${results}`)
  connection.transaction.removeHeader('X-Haraka-Karma')
  connection.transaction.addHeader('X-Haraka-Karma', results)

  return this.shouldWeDeny(next, connection, 'data_post')
}

function increment(connection, key, _val) {
  if (!this.db) return

  this.db.hIncrBy(`karma|${connection.remote.ip}`, key, 1)

  const asnkey = this.getAsnKey(connection)
  if (asnkey) this.db.hIncrBy(asnkey, key, 1)
}

function hookDisconnect(next, connection) {
  if (this.shouldWeSkip(connection)) return next()

  this.redisUnsubscribe(connection)

  const k = connection.results.get('karma')
  if (!k || k.score === undefined) {
    connection.results.add(this, { err: 'karma results missing' })
    return next()
  }

  if (!this.cfg.thresholds) {
    this.checkAwards(connection)
    connection.results.add(this, { msg: 'no action', emit: true })
    return next()
  }

  if (k.score > (this.cfg.thresholds.positive || 3)) {
    this.increment(connection, 'good', 1)
  }
  if (k.score < 0) {
    this.increment(connection, 'bad', 1)
  }

  connection.results.add(this, { emit: true })
  next()
}

function getAwardLocFromNote(connection, award) {
  if (connection.transaction) {
    const obj = this.assembleNoteObj(connection.transaction, award)
    if (obj) return obj
  }

  const obj = this.assembleNoteObj(connection, award)
  if (obj) return obj
}

function getAwardLocFromResults(connection, locBits) {
  let piName = locBits[1]
  let notekey = locBits[2]

  if (phasePrefixes.includes(piName)) {
    // phase-prefixed plugin IDs (rcpt_to.qmd) are config IDs: verbatim
    piName = `${locBits[1]}.${locBits[2]}`
    notekey = locBits[3]
  }

  let obj
  if (connection.transaction) obj = connection.transaction.results.get(piName)

  if (!obj) obj = connection.results.get(piName)
  if (!obj) return

  // result property names are our schema → camelCase
  if (notekey) return obj[toCamelCase(notekey)]
  return obj
}

function getAwardLocation(connection, awardKey) {
  // based on award key, find the requested note or result
  const bits = awardKey.split('@')
  const locBits = bits[0].split('.')
  if (locBits.length === 1) return connection[bits[0]] // ex: relaying

  if (locBits[0] === 'notes') {
    // ex: notes.spf_mail_helo
    return this.getAwardLocFromNote(connection, bits[0])
  }

  if (locBits[0] === 'results') {
    // ex: results.geoip.distance
    return this.getAwardLocFromResults(connection, locBits)
  }

  // ex: transaction.results.spf
  if (
    connection.transaction &&
    locBits[0] === 'transaction' &&
    locBits[1] === 'results'
  ) {
    locBits.shift()
    return this.getAwardLocFromResults(connection.transaction, locBits)
  }

  connection.logdebug(this, `unknown location for ${awardKey}`)
}

function getAwardCondition(noteKey, noteVal) {
  let wants
  const keybits = noteKey.split('@')
  if (keybits[1]) {
    wants = keybits[1]
  }

  const valbits = noteVal.split(/\s+/)
  if (!valbits[1]) return wants
  if (valbits[1] !== 'if') return wants // no if condition

  if (valbits[2].match(/^(equals|gt|lt|match)$/)) {
    if (valbits[3]) wants = valbits[3]
  }
  return wants
}

function checkAwards(connection) {
  const karma = connection.results.get('karma')
  if (!karma?.todo) return

  for (const key in karma.todo) {
    //     loc                     =     terms
    // note_location [@wants]      = award [conditions]
    // results.geoip.too_far       = -1
    // results.geoip.distance@4000 = -1 if gt 4000
    const awardTerms = karma.todo[key]

    const note = this.getAwardLocation(connection, key)
    if (note === undefined) continue
    let wants = this.getAwardCondition(key, awardTerms)

    // test the desired condition
    const bits = awardTerms.split(/\s+/)
    const award = parseFloat(bits[0])
    if (bits[1] !== 'if') {
      // no if conditions
      if (!note) continue // failed truth test
      if (!wants) {
        // no wants, truth matches
        this.applyAward(connection, key, award)
        delete karma.todo[key]
        continue
      }
      if (note !== wants) continue // didn't match
    }

    // the matching logic here is inverted, weeding out misses (continue)
    // Matches fall through (break) to the apply_award below.
    const condition = bits[2]
    switch (condition) {
      case 'equals':
        if (wants != note) continue
        break
      case 'gt':
        if (parseFloat(note) <= parseFloat(wants)) continue
        break
      case 'lt':
        if (parseFloat(note) >= parseFloat(wants)) continue
        break
      case 'match':
        if (Array.isArray(note)) {
          if (new RegExp(wants, 'i').test(note)) break
        }
        if (note.toString().match(new RegExp(wants, 'i'))) break
        continue
      case 'length': {
        const operator = bits[3]
        if (bits[4]) {
          wants = bits[4]
        }
        switch (operator) {
          case 'gt':
            if (note.length <= parseFloat(wants)) continue
            break
          case 'lt':
            if (note.length >= parseFloat(wants)) continue
            break
          case 'equals':
            if (note.length !== parseFloat(wants)) continue
            break
          default:
            connection.logerror(
              this,
              `length operator "${operator}" not supported.`,
            )
            continue
        }
        break
      }
      case 'in': // if in pass whitelisted
        if (bits[4]) {
          wants = bits[4]
        }
        if (!Array.isArray(note)) continue
        if (!wants) continue
        if (note.indexOf(wants) !== -1) break // found!
        continue
      default:
        continue
    }
    this.applyAward(connection, key, award)
    delete karma.todo[key]
  }
}

function applyAward(connection, nl, award) {
  if (!award) return
  if (isNaN(award)) {
    // garbage in config
    connection.logerror(this, `non-numeric award from: ${nl}:${award}`)
    return
  }

  nl = nl.split('@')[0] // strip off @... if present

  connection.results.incr(this, { score: award })
  connection.logdebug(this, `applied ${nl}:${award}`)

  let trimmed
  if (nl.startsWith('notes.')) trimmed = nl.slice(6)
  else if (nl.startsWith('results.')) trimmed = nl.slice(8)
  else if (nl.startsWith('transaction.results.')) trimmed = nl.slice(20)
  else trimmed = nl

  if (trimmed.startsWith('rcpt_to.')) trimmed = trimmed.slice(8)
  else if (trimmed.startsWith('mail_from.')) trimmed = trimmed.slice(10)
  else if (trimmed.startsWith('connect.')) trimmed = trimmed.slice(8)
  else if (trimmed.startsWith('data.')) trimmed = trimmed.slice(5)

  if (award > 0) connection.results.add(this, { pass: trimmed })
  if (award < 0) connection.results.add(this, { fail: trimmed })
}

function checkSpammyTld(mailFrom, connection) {
  if (!this.cfg.spammyTlds) return
  if (mailFrom.isNull()) return // null sender (bounce)

  const labels = mailFrom.host.split('.')

  for (let i = 0; i < labels.length; i++) {
    const suffix = labels.slice(i).join('.')
    const tldPenalty = parseFloat(this.cfg.spammyTlds[suffix] || 0)
    if (tldPenalty === 0) continue

    connection.results.incr(this, { score: tldPenalty })
    connection.results.add(this, { fail: 'spammy.TLD' })
    return
  }
}

function checkSyntaxRcptto(connection) {
  // look for an illegal (RFC 5321,(2)821) space in envelope recipient
  const fullRcpt = connection.currentLine
  if (fullRcpt.toUpperCase().substring(0, 9) === 'RCPT TO:<') return

  connection.loginfo(this, `illegal envelope address format: ${fullRcpt}`)
  connection.results.add(this, { fail: 'rfc5321.RcptTo' })
}

function assembleNoteObj(prefix, key) {
  let note = prefix
  const parts = key.split('.')
  while (parts.length > 0) {
    let next = parts.shift()
    if (phasePrefixes.includes(next)) {
      // literal dotted note name (rcpt_to.qmd), stored verbatim
      next = `${next}.${parts.shift()}`
    } else {
      // note properties are our identifiers → camelCase
      next = toCamelCase(next)
    }
    note = note[next]
    if (note === null || note === undefined) break
  }
  return note
}

async function checkAsn(connection, asnkey) {
  if (!this.db) return

  const reportAs = { name: this.name }
  if (this.cfg.asn.reportAs) reportAs.name = this.cfg.asn.reportAs

  try {
    const res = await this.db.hGetAll(asnkey)

    if (!res || Object.keys(res).length === 0) {
      const expire = (this.cfg.redis.expireDays || 60) * 86400 // days
      this.initAsn(asnkey, expire)
      return
    }

    this.db.hIncrBy(asnkey, 'connections', 1)
    const asnScore = Number(res.good || 0) - Number(res.bad || 0)

    if (asnScore) {
      connection.results.add(reportAs, { asnScore })
      if (asnScore < -5) {
        connection.results.add(reportAs, { fail: 'asn:history' })
      } else if (asnScore > 5) {
        connection.results.add(reportAs, { pass: 'asn:history' })
      }
    }

    if (Number(res.bad || 0) > 5 && Number(res.good || 0) === 0) {
      connection.results.add(reportAs, { fail: 'asn:all_bad' })
    }
    if (Number(res.good || 0) > 5 && Number(res.bad || 0) === 0) {
      connection.results.add(reportAs, { pass: 'asn:all_good' })
    }

    connection.results.add(reportAs, { emit: true })
  } catch (err) {
    connection.results.add(this, { err })
  }
}

async function initIp(dbkey, rip, expire) {
  if (!this.db) return
  await this.db
    .multi()
    .hSet(dbkey, { bad: 0, good: 0, connections: 1 })
    .expire(dbkey, expire)
    .exec()
}

function getAsnKey(connection) {
  if (!this.cfg.asn.enable) return
  let asn = connection.results.get('asn')
  if (!asn || !asn.asn) asn = connection.results.get('geoip')
  if (!asn || !asn.asn || isNaN(asn.asn)) return
  return `as${asn.asn}`
}

function initAsn(asnkey, expire) {
  if (!this.db) return
  this.db
    .multi()
    .hSet(asnkey, { bad: 0, good: 0, connections: 1 })
    .expire(asnkey, expire * 2) // keep ASN longer
    .exec()
}

let stringToArray = (input) => {
  if (typeof input !== 'string') throw new Error('Input must be a string')
  return input.split(/[\s,;]+/).filter((item) => item) // split and remove empty items
}

export { applyAward, applyTarpit, assembleNoteObj, checkAsn, checkAwards, checkResult, checkResultAsn, checkResultEqual, checkResultExists, checkResultGt, checkResultLength, checkResultLt, checkResultMatch, checkSpammyTld, checkSyntaxRcptto, getAsnKey, getAwardCondition, getAwardLocFromNote, getAwardLocFromResults, getAwardLocation, hookConnect, hookData, hookDataPost, hookDeny, hookDisconnect, hookEhlo, hookHelo, hookMail, hookNoop, hookQueue, hookQueueOutbound, hookRcpt, hookRcptOk, hookResetTransaction, hookUnrecognizedCommand, hookVrfy, increment, initAsn, initIp, ipHistoryFromRedis, loadKarmaIni, preparseResultAwards, register, resultAsArray, resultsInit, shouldRspamdDeny, shouldWeDeny, shouldWeSkip, stringToArray, tarpitDelay, tarpitDelayMsa, trackInterceptedRc }

const plugin = { applyAward, applyTarpit, assembleNoteObj, checkAsn, checkAwards, checkResult, checkResultAsn, checkResultEqual, checkResultExists, checkResultGt, checkResultLength, checkResultLt, checkResultMatch, checkSpammyTld, checkSyntaxRcptto, getAsnKey, getAwardCondition, getAwardLocFromNote, getAwardLocFromResults, getAwardLocation, hookConnect, hookData, hookDataPost, hookDeny, hookDisconnect, hookEhlo, hookHelo, hookMail, hookNoop, hookQueue, hookQueueOutbound, hookRcpt, hookRcptOk, hookResetTransaction, hookUnrecognizedCommand, hookVrfy, increment, initAsn, initIp, ipHistoryFromRedis, loadKarmaIni, preparseResultAwards, register, resultAsArray, resultsInit, shouldRspamdDeny, shouldWeDeny, shouldWeSkip, stringToArray, tarpitDelay, tarpitDelayMsa, trackInterceptedRc }
export default plugin
