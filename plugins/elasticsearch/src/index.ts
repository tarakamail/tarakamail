import { Client } from '@elastic/elasticsearch'

import os from 'node:os'
import utils from '@tarakamail/core/utils'

// log to Elasticsearch


function register() {
  this.loadEsIni()

  this.esConnect((err) => {
    if (err) return
    this.registerHook('reset_transaction', 'log_transaction')
    this.registerHook('disconnect', 'log_connection')
    this.registerHook('delivered', 'log_delivery')
    this.registerHook('deferred', 'log_delay')
    this.registerHook('bounce', 'log_bounce')
  })
}

function loadEsIni() {
  this.cfg = this.config.get(
    'elasticsearch.ini',
    {
      booleans: [
        '*.rejectUnauthorized',
        '+log.connections',
        '+log.delay',
        '+log.delivery',
        '+log.bounce',
      ],
    },
    () => {
      this.loadEsIni()
    },
  )

  this.getEsHosts()

  if (this.cfg.ignoreHosts) {
    // convert bare entries (w/undef values) to true
    for (const h in this.cfg.ignoreHosts) {
      if (!this.cfg.ignoreHosts[h]) this.cfg.ignoreHosts[h] = true
    }
  }

  this.cfg.headers = this.cfg.headers
    ? Object.keys(this.cfg.headers)
    : ['From', 'To', 'Subject']

  this.cfg.connProps = this.cfg.connectionProperties || {
    relaying: undefined,
    totalbytes: undefined,
    pipelining: undefined,
    earlyTalker: undefined,
  }

  this.cfg.index ??= {}
  if (!this.cfg.index.timestamp) this.cfg.index.timestamp = 'timestamp'

  // Cloud ID overrides hosts
  this.clientArgs = { maxRetries: 5 }
  if (this.cfg.cloud?.id) {
    this.loginfo('Using Cloud ID')
    this.clientArgs.cloud = { id: this.cfg.cloud.id }
  } else {
    this.loginfo('Using nodes')
    this.clientArgs.nodes = this.cfg.esHosts
  }
  if (this.cfg.auth && Object.keys(this.cfg.auth).length > 0)
    this.clientArgs.auth = this.cfg.auth
  if (this.cfg.tls && Object.keys(this.cfg.tls).length > 0)
    this.clientArgs.tls = this.cfg.tls

  // Handling legacy setting for log.connections
  if (this.cfg.main?.logConnections === 'false')
    this.cfg.log.connections = false
}

function getEsHosts() {
  this.cfg.esHosts = [] // default: http://localhost:9200

  if (!this.cfg.hosts) return // no [hosts] config

  for (const host in this.cfg.hosts) {
    if (this.cfg.hosts[host]) {
      this.cfg.esHosts.push(this.cfg.hosts[host])
    } else {
      this.cfg.esHosts.push(`http://${host}:9200`)
    }
  }
}

function esConnect(done) {
  this.es = new Client(this.clientArgs)

  this.es
    .ping()
    .then(() => {
      this.lognotice(this, 'connected')
    })
    .catch((error) => {
      this.logerror(this, 'cluster is down!')
      this.logerror(this, error.message)
    })
    .finally(() => {
      if (done) done()
    })
}

// Fire-and-forget index of a document. Failures are logged via errLogger,
// which is the connection in connection hooks or the plugin in outbound hooks
function esIndex(index, id, document, errLogger) {
  return this.es.create({ index, id, document }).catch((error) => {
    errLogger.logerror(this, error.message)
  })
}

function logTransaction(next, connection) {
  if (this.cfg.ignoreHosts) {
    if (this.cfg.ignoreHosts[connection.remote.host]) return next()
  }

  const res = this.getPluginResults(connection)
  if (this.cfg.topLevelNames && this.cfg.topLevelNames.message) {
    res[this.cfg.topLevelNames.message] = res.message
    delete res.message
  }
  // Timestamp
  res[this.cfg.index.timestamp] = new Date().toISOString()

  this.populateConnProperties(connection, res)
  this.esIndex(
    this.getIndexName('transaction'),
    connection.transaction.uuid,
    res,
    connection,
  )

  // hook reset_transaction doesn't seem to wait for next(). If I
  // wait until after I get a response back from ES, Haraka throws
  // "Error: We are already running hooks!". So, record that we've sent
  // to ES (so connection isn't saved) and hope for the best.
  connection.notes.elasticsearch = connection.tranCount
  next()
}

function logConnection(next, connection) {
  if (!this.cfg.log.connections) return next()

  if (this.cfg.ignoreHosts) {
    if (this.cfg.ignoreHosts[connection.remote.host]) return next()
  }

  if (
    connection.notes.elasticsearch &&
    connection.notes.elasticsearch === connection.tranCount
  ) {
    connection.logdebug(this, 'skipping already logged txn')
    return next()
  }

  const res = this.getPluginResults(connection)
  // Timestamp
  res[this.cfg.index.timestamp] = new Date().toISOString()

  this.populateConnProperties(connection, res)

  // connection.lognotice(this, JSON.stringify(res));
  this.esIndex(
    this.getIndexName('connection'),
    connection.uuid,
    res,
    connection,
  )

  next()
}

// Hook for logging delivered messages
function logDelivery(next, hmail, params) {
  if (!this.cfg.log.delivery) return next() // main.log_delivery = false
  const doc = this.populateFromHmail(hmail)
  // params: [host, ip, response, delay, port, mode, ok_recips, secured]
  const [host, ip, response, delay, port, , , secured] = params
  if (!doc.remote) doc.remote = {}
  doc.remote.host = host
  doc.remote.ip = ip
  doc.remote.port = port

  if (!doc.outbound) doc.outbound = {}
  doc.outbound.response = response
  doc.outbound.delay = delay
  doc.outbound.secured = secured
  doc.outbound.result = 'Delivered'
  // Timestamp
  doc[this.cfg.index.timestamp] = new Date().toISOString()

  this.esIndex(this.getIndexName('transaction'), utils.uuid(), doc, this)

  next()
}

// Hook for logging a delayed message
function logDelay(next, hmail, errorObj) {
  if (!this.cfg.log.delay) return next()

  const doc = this.populateFromHmail(hmail)
  if (!doc.outbound) doc.outbound = {}
  doc.outbound.result = 'Delayed'
  doc.outbound.response = errorObj.err
  doc.outbound.delay = errorObj.delay

  // Timestamp
  doc[this.cfg.index.timestamp] = new Date().toISOString()
  this.esIndex(this.getIndexName('transaction'), utils.uuid(), doc, this)

  next()
}

// Hook for logging a bounced message
function logBounce(next, hmail, errorObj) {
  if (!this.cfg.log.bounce) return next()

  const doc = this.populateFromHmail(hmail)
  if (!doc.outbound) doc.outbound = {}
  doc.outbound.result = 'Bounced'
  doc.outbound.response =
    errorObj.mx + ' says: Could not deliver to ' + errorObj.bouncedRcpt

  // Timestamp
  doc[this.cfg.index.timestamp] = new Date().toISOString()
  this.esIndex(this.getIndexName('transaction'), utils.uuid(), doc, this)

  next()
}

// Extracts transaction and message info from the hmail.todo object
function populateFromHmail(hmail) {
  // Parse the hmail.todo object
  const res = {}
  res.message = {}
  res.transaction = {
    uuid: hmail.todo.uuid,
  }
  // Handles multiple recipients
  const toArr = []
  for (const rcpt of hmail.todo.rcptTo) {
    if (hmail.todo.rcptTo[rcpt]) {
      toArr.push(hmail.todo.rcptTo[rcpt].address)
    } else {
      toArr.push(rcpt.address)
    }
  }
  res.message.header = {
    To: toArr.join(', '),
    From: hmail.todo.mailFrom.address,
  }
  res.outbound = {
    domain: hmail.todo.domain,
  }

  return res
}

function objToArray(obj) {
  const arr = []
  if (!obj || typeof obj !== 'object') return arr
  for (const k in obj) {
    arr.push({ k, v: obj[k] })
  }
  return arr
}

function getIndexName(section) {
  // Elasticsearch indexes named like: smtp-connection-yyyy-mm-dd
  //                                   smtp-transaction-yyyy-mm-dd
  let name = `smtp-${section}`
  if (this.cfg.index && this.cfg.index[section]) {
    name = this.cfg.index[section]
  }

  const date = new Date()

  const d = date.getUTCDate().toString().padStart(2, '0')
  const m = (date.getUTCMonth() + 1).toString().padStart(2, '0')
  const y = date.getUTCFullYear()

  switch (this.cfg.index.interval) {
    case 'year':
      return `${name}-${y}`
    case 'month':
      return `${name}-${y}-${m}`
    case 'auto':
      return `${name}`
    default: // day
      return `${name}-${y}-${m}-${d}`
  }
}

function populateConnProperties(conn, res) {
  let connRes = res

  if (this.cfg.topLevelNames?.connection) {
    if (!res[this.cfg.topLevelNames.connection]) {
      res[this.cfg.topLevelNames.connection] = {}
    }
    connRes = res[this.cfg.topLevelNames.connection]
  }
  if (conn.transaction?.uuid) {
    connRes.transaction = {
      uuid: conn.transaction.uuid,
    }
  }

  connRes.local = {
    ip: conn.local.ip,
    port: conn.local.port,
    host: this.cfg.hostname || os.hostname(),
  }
  connRes.remote = {
    ip: conn.remote.ip,
    host: conn.remote.host,
    port: conn.remote.port,
  }
  connRes.hello = {
    host: conn.hello.host,
    verb: conn.hello.verb,
  }
  connRes.tls = {
    enabled: conn.tls.enabled,
  }

  if (!connRes.auth) {
    connRes.auth = {}
    if (this.cfg.topLevelNames && this.cfg.topLevelNames.plugin) {
      const pia = this.cfg.topLevelNames.plugin
      if (res[pia] && res[pia].auth) {
        connRes.auth = res[pia].auth
        delete res[pia].auth
      }
    } else {
      if (res.auth) {
        connRes.auth = res.auth
        delete res.auth
      }
    }
  }

  connRes.count = {
    errors: conn.errors,
    msg: conn.msgCount,
    rcpt: conn.rcptCount,
    trans: conn.tranCount,
  }

  for (const f in this.cfg.connProps) {
    if (conn[f] === undefined) continue
    if (conn[f] === 0) continue
    if (this.cfg.connProps[f]) {
      // alias specified
      connRes[this.cfg.connProps[f]] = conn[f]
    } else {
      connRes[f] = conn[f]
    }
  }

  connRes.duration = (Date.now() - conn.startTime) / 1000
}

function getPluginResults(connection) {
  let name

  // make a copy of the result store, so subsequent changes don't alter the original (by reference)
  const pir = JSON.parse(JSON.stringify(connection.results.getAll()))
  for (name in pir) {
    this.trimPluginName(pir, name)
  }
  for (name in pir) {
    this.pruneNoisy(pir, name)
    this.pruneEmpty(pir[name])
    this.pruneZero(pir, name)
    this.pruneRedundantCxn(pir, name)
  }

  if (!connection.transaction) return this.nestPluginResults(pir)

  let txr
  try {
    txr = JSON.parse(JSON.stringify(connection.transaction.results.getAll()))
  } catch (e) {
    connection.transaction.results.add(this, { err: e.message })
    return this.nestPluginResults(pir)
  }

  for (name in txr) {
    this.trimPluginName(txr, name)
  }
  for (name in txr) {
    this.pruneNoisy(txr, name)
    this.pruneEmpty(txr[name])
    this.pruneZero(txr, name)
    this.pruneRedundantTxn(txr, name)
  }

  // merge transaction results into connection results
  for (name in txr) {
    if (!pir[name]) {
      pir[name] = txr[name]
    } else {
      utils.extend(pir[name], txr[name])
    }
    delete txr[name]
  }

  this.populateMessage(pir, connection)
  return this.nestPluginResults(pir)
}

function populateMessage(pir, connection) {
  pir.message = {
    bytes: connection.transaction.dataBytes,
    envelope: {
      sender: '',
      recipient: [],
    },
    header: {},
    body: {
      attachment: [],
    },
    queue: {},
  }

  if (pir.mailFrom && pir.mailFrom.address) {
    pir.message.envelope.sender = pir.mailFrom.address.toLowerCase()
    delete pir.mailFrom.address
  }

  if (pir.rcptTo && pir.rcptTo.recipient) {
    for (const key in pir.rcptTo.recipient) {
      pir.rcptTo.recipient[key].address =
        pir.rcptTo.recipient[key].address.toLowerCase()
    }
    pir.message.envelope.recipient = pir.rcptTo.recipient
    delete pir.rcptTo
  }

  if (pir.attachment && pir.attachment.attach) {
    pir.message.body.attachment = pir.attachment.attach
    delete pir.attachment
  }
  if (pir.queue) {
    pir.message.queue = pir.queue
    delete pir.queue
  }

  for (const h of this.cfg.headers) {
    let r = connection.transaction.header.getDecoded(h)
    if (!r) continue
    if (h.toLowerCase() === 'date') r = new Date(r).toISOString()
    pir.message.header[h.toLowerCase()] = r
  }
}

function nestPluginResults(res) {
  if (!this.cfg.topLevelNames) return res
  if (!this.cfg.topLevelNames.plugin) return res

  const newRes = {}
  if (res.message) {
    newRes.message = res.message
    delete res.message
  }
  newRes[this.cfg.topLevelNames.plugin] = res
  return newRes
}

function trimPluginName(res, name) {
  let trimmed = name

  const parts = name.split('.')
  if (parts.length > 1) {
    switch (parts[0]) {
      case 'helo':
        trimmed = 'helo'
        break
      // for names like: data.headers or connect.geoip, strip off the phase prefix
      case 'connect':
      case 'mailFrom':
      case 'rcptTo':
      case 'data':
        trimmed = parts.slice(1).join('.')
    }
  }
  if (trimmed === name) return

  res[trimmed] = res[name]
  delete res[name]
  /* eslint no-useless-assignment: off */
  name = trimmed
}

function pruneEmpty(pi) {
  // remove undefined keys and empty strings, arrays, or objects
  for (const e in pi) {
    const val = pi[e]
    if (val === undefined || val === null) {
      delete pi[e]
      continue
    }

    if (typeof val === 'string') {
      if (val === '') delete pi[e]
    } else if (Array.isArray(val)) {
      if (val.length === 0) delete pi[e]
    } else if (typeof val === 'object') {
      if (Object.keys(val).length === 0) delete pi[e]
    }
  }
}

function pruneNoisy(res, pi) {
  if (res[pi].human) delete res[pi].human
  if (res[pi].humanHtml) delete res[pi].humanHtml
  if (res[pi]._watchSaw) delete res[pi]._watchSaw

  switch (pi) {
    case 'access':
      delete res.access.pass
      break
    case 'dnsbl':
      delete res.dnsbl.pass
      break
    case 'fcrdns':
      res.fcrdns.ptrNameToIp = this.objToArray(res.fcrdns.ptrNameToIp)
      break
    case 'geoip':
      delete res.geoip.ll
      break
    case 'helo':
      delete res._skipHooks
      break
    case 'karma':
      for (const f of [
        'todo',
        'pass',
        'skip',
        'asn_bad',
        'asn_connections',
        'asn_good',
      ]) {
        delete res.karma[f]
      }
      break
    case 'p0f':
      for (const f of [
        'distance',
        'first_seen',
        'last_chg',
        'last_nat',
        'last_seen',
        'total_conn',
        'up_mod_days',
      ]) {
        delete res.p0f[f]
      }
      break
    case 'max_unrecognized_commands':
      res.unrecognizedCommands = res.maxUnrecognizedCommands.count
      delete res.maxUnrecognizedCommands
      break
    case 'rspamd':
      if (res.rspamd.symbols) delete res.rspamd.symbols
      delete res.rspamd.isSkipped
      break
    case 'spamassassin':
      delete res.spamassassin.line0
      if (res.spamassassin.headers) {
        delete res.spamassassin.headers.Tests
        delete res.spamassassin.headers.Level
      }
      break
    case 'tls':
      delete res.tls.peerCertificate // 46 keys
      break
    case 'uribl':
      delete res.uribl.skip
      delete res.uribl.pass
      break
  }
}

function pruneZero(res, name) {
  for (const e in res[name]) {
    if (res[name][e] === 0) delete res[name][e]
  }
}

function pruneRedundantCxn(res, name) {
  switch (name) {
    case 'local':
    case 'remote':
    case 'reset':
      delete res[name]
      break
    case 'helo':
      if (res.helo && res.helo.heloHost) delete res.helo.heloHost
      break
    case 'p0f':
      if (res.p0f && res.p0f.query) delete res.p0f.query
      break
  }
}

function pruneRedundantTxn(res, name) {
  switch (name) {
    case 'local':
    case 'remote':
    case 'reset':
      delete res[name]
      break
    case 'spamassassin':
      if (!res.spamassassin) break
      delete res.spamassassin.hits
      if (!res.spamassassin.headers) break
      if (!res.spamassassin.headers.Flag) break
      delete res.spamassassin.headers.Flag
      break
  }
}

export { esConnect, esIndex, getIndexName, getEsHosts, getPluginResults, loadEsIni, logBounce, logConnection, logDelay, logDelivery, logTransaction, nestPluginResults, objToArray, populateConnProperties, populateFromHmail, populateMessage, pruneEmpty, pruneNoisy, pruneRedundantCxn, pruneRedundantTxn, pruneZero, register, trimPluginName }

const plugin = { esConnect, esIndex, getIndexName, getEsHosts, getPluginResults, loadEsIni, logBounce, logConnection, logDelay, logDelivery, logTransaction, nestPluginResults, objToArray, populateConnProperties, populateFromHmail, populateMessage, pruneEmpty, pruneNoisy, pruneRedundantCxn, pruneRedundantTxn, pruneZero, register, trimPluginName }
export default plugin
