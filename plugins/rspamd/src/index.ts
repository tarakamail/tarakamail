import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'

import { Writable } from 'node:stream'
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import DSN from '@tarakamail/core/dsn'

// node built-ins




// haraka libs

function register() {
  this.loadRspamdIni()
  // explicit hook (not magic hook_data_post) so the plugin can be inherited;
  // don't rename. guarded so inheritors don't re-register. haraka/Haraka#3604
  if (this.name === 'rspamd')
    this.registerHook('data_post', 'rspamd_data_post')
}

const iniBooleans = [
  '-check.authenticated',
  '+dkim.enabled',
  '-check.private_ip',
  '-check.local_ip',
  '-check.relay',
  '+reject.spam',
  '-reject.authenticated',
  '+rewrite_subject.enabled',
  '+rmilter_headers.enabled',
  '+soft_reject.enabled',
  '+smtp_message.enabled',
  '-defer.error',
  '-defer.timeout',
  '-request.pass_all',
  '-request.body_block',
  '-request.groups',
  '-request.milter',
  '-request.no_log',
  '-request.profile',
  '-request.skip',
  '-request.skip_process',
  '-request.zstd',
  '-request.ext_urls',
  '-request.raw',
  '+tls.reject_unauthorized',
]

function loadRspamdIni() {
  this.cfg = this.config.get('rspamd.ini', { booleans: iniBooleans }, () =>
    this.loadRspamdIni(),
  )

  this.cfg.reject.message ??= 'Detected as spam'
  this.cfg.softReject.message ??= 'Deferred by policy'
  this.cfg.spambar ??= { positive: '+', negative: '-', neutral: '/' }
  this.cfg.main.host ??= 'localhost'
  this.cfg.main.port ??= 11333
  this.cfg.main.path ??= '/checkv2'
  this.cfg.main.scheme ??= 'http'
  this.cfg.subject ??= '[SPAM] %s'
  this.cfg.main.addHeaders ??=
    this.cfg.main.alwaysAddHeaders === true ? 'always' : 'sometimes'
  this.cfg.tls ??= {}
  this.cfg.tls.rejectUnauthorized ??= true
  this.cfg.request ??= {}
}

function getOptions(connection) {
  // https://docs.rspamd.com/developers/protocol
  // https://github.com/rspamd/rspamd/blob/master/rules/headers_checks.lua
  const options = { headers: {}, path: this.cfg.main.path, method: 'POST' }
  setTransport(options, this.cfg)

  if (wantsCheckv3(this.cfg)) {
    // rspamd ignores per-message HTTP request headers on /checkv3: the
    // metadata travels as a JSON part of the multipart body instead (see
    // get_v3_metadata). Accept selects the flat JSON reply, the same shape
    // /checkv2 returns.
    setUpstreamAuth(options, this.cfg, this.environment)
    options.headers.Accept = 'application/json'
    return options
  }

  setProtocol(options, this.cfg)
  setAuth(options, connection)
  setRemote(options, connection)
  setSpf(options, connection)
  setEnvelope(options, connection)
  setTls(options, connection)
  setUpstreamAuth(options, this.cfg, this.environment)
  setCustomHeaders(options, this.cfg)
  return options
}

function setTransport(options, cfg) {
  if (cfg.main.unixSocket) {
    options.socketPath = cfg.main.unixSocket
    return
  }

  options.host = cfg.main.host
  options.port = cfg.main.port
  if (getScheme(cfg) === 'https') {
    options.protocol = 'https:'
    setHttpsTransport(options, cfg)
  } else {
    options.protocol = 'http:'
  }
}

function getScheme(cfg) {
  const scheme = cfg.main.scheme?.toLowerCase()
  return scheme === 'https' ? 'https' : 'http'
}

function setHttpsTransport(options, cfg) {
  const tls = cfg.tls ?? {}
  options.rejectUnauthorized = tls.rejectUnauthorized !== false
  if (tls.servername) options.servername = tls.servername
  if (tls.caFile) options.ca = fs.readFileSync(tls.caFile)
  if (tls.certFile) options.cert = fs.readFileSync(tls.certFile)
  if (tls.keyFile) options.key = fs.readFileSync(tls.keyFile)
}

function setProtocol(options, cfg) {
  const req = cfg.request ?? {}
  if (req.settingsId) options.headers['Settings-ID'] = req.settingsId
  if (req.settings) options.headers.Settings = req.settings
  if (req.passAll) options.headers.Pass = 'all'
  if (req.raw) options.headers.Raw = 'yes'

  const flags = getFlags(req)
  if (flags.length) options.headers.Flags = flags.join(',')
  if (req.urlFormat) options.headers['URL-Format'] = req.urlFormat
}

function getFlags(req) {
  const flags = new Set(parseFlags(req.flags))
  // config keys are camelCase; the flag names sent to rspamd are protocol
  // values and must keep their wire spelling (e.g. ext_urls)
  const boolFlags = {
    body_block: req.bodyBlock,
    ext_urls: req.extUrls,
    groups: req.groups,
    milter: req.milter,
    no_log: req.noLog,
    profile: req.profile,
    skip: req.skip,
    skip_process: req.skipProcess,
    zstd: req.zstd,
  }
  for (const [flag, enabled] of Object.entries(boolFlags)) {
    if (enabled) flags.add(flag)
  }
  return [...flags]
}

function parseFlags(raw) {
  if (Array.isArray(raw)) return raw.map((v) => `${v}`.trim()).filter((v) => v)
  if (typeof raw !== 'string') return []
  return raw
    .split(',')
    .map((v) => v.trim())
    .filter((v) => v)
}

function setUpstreamAuth(options, cfg, environment = {}) {
  const auth = cfg.auth ?? {}
  if (auth.basicUser) {
    const authPass = auth.basicPass ?? ''
    const token = Buffer.from(`${auth.basicUser}:${authPass}`).toString(
      'base64',
    )
    options.headers.Authorization = `Basic ${token}`
  }

  if (!auth.header) return
  const envValue = auth.valueEnv ? environment[auth.valueEnv] : undefined
  const headerValue = envValue ?? auth.value
  if (headerValue) options.headers[auth.header] = headerValue
}

function setCustomHeaders(options, cfg) {
  const headers = cfg.requestHeaders
  if (!headers || typeof headers !== 'object') return

  for (const [key, value] of Object.entries(headers)) {
    if (!value) continue
    options.headers[key] = `${value}`
  }
}

function setAuth(options, connection) {
  if (connection.notes.authUser)
    options.headers.User = connection.notes.authUser
}

function setRemote(options, connection) {
  if (connection.remote.ip) options.headers.IP = connection.remote.ip
  const fcrdns = connection.results.get('fcrdns')
  const host = fcrdns?.fcrdns?.[0] ?? connection.remote.host
  if (host) options.headers.Hostname = host
  if (connection.hello.host) options.headers.Helo = connection.hello.host
}

function setSpf(options, connection) {
  const spf =
    connection.transaction.results.get('spf') ?? connection.results.get('spf')
  if (spf?.result) options.headers.SPF = { result: spf.result.toLowerCase() }
}

function setEnvelope(options, connection) {
  const txn = connection.transaction
  const from = txn.mailFrom?.address?.toString()
  if (from) options.headers.From = from

  const rcpts = txn.rcptTo
  if (rcpts?.length) {
    options.headers.Rcpt = rcpts.map((r) => r.address)
    // for per-user options
    if (rcpts.length === 1)
      options.headers['Deliver-To'] = options.headers.Rcpt[0]
  }

  if (txn.uuid) options.headers['Queue-Id'] = txn.uuid
}

function setTls(options, connection) {
  if (!connection.tls.enabled) return
  options.headers['TLS-Cipher'] = connection.tls.cipher.name
  options.headers['TLS-Version'] = connection.tls.cipher.version
}

function wantsCheckv3(cfg) {
  return cfg.main.path === '/checkv3'
}

// Per-message metadata for /checkv3. Everything the set_* helpers above put
// into HTTP request headers for /checkv2 rides in a JSON body part instead,
// so envelope values never pass through HTTP header validation: a non-ASCII
// MAIL FROM / RCPT no longer aborts the scan with ERR_INVALID_CHAR on
// Node >= 20, nor triggers rspamd's BROKEN_HEADERS.
function getV3Metadata(connection) {
  const md = {}
  setV3Remote(md, connection)
  setV3Envelope(md, connection)
  setV3Tls(md, connection)
  setV3Controls(md, this.cfg, connection, this)
  return md
}

function setV3Remote(md, connection) {
  if (connection.remote.ip) md.ip = connection.remote.ip
  const fcrdns = connection.results.get('fcrdns')
  const host = fcrdns?.fcrdns?.[0] ?? connection.remote.host
  if (host) md.hostname = host
  if (connection.hello.host) md.helo = connection.hello.host
  if (connection.notes.authUser) md.user = connection.notes.authUser
}

function setV3Envelope(md, connection) {
  const txn = connection.transaction
  const from = txn.mailFrom?.address?.toString()
  if (from) md.from = from

  const rcpts = txn.rcptTo
  if (rcpts?.length) {
    md.rcpt = rcpts.map((r) => r.address)
    // for per-user options
    if (rcpts.length === 1) md.deliverTo = md.rcpt[0]
  }

  if (txn.uuid) md.queueId = txn.uuid
}

function setV3Tls(md, connection) {
  if (!connection.tls.enabled) return
  md.tls = {
    cipher: connection.tls.cipher.name,
    version: connection.tls.cipher.version,
  }
}

function setV3Controls(md, cfg, connection, plugin) {
  const req = cfg.request ?? {}
  if (req.settingsId) md.settingsId = req.settingsId
  if (req.settings) setV3Settings(md, req.settings, connection, plugin)
  if (req.raw) md.raw = true

  // pass_all is a protocol flag in the metadata, not a Pass header
  const flags = new Set(getFlags(req))
  if (req.passAll) flags.add('pass_all')
  if (flags.size) md.flags = [...flags]

  // custom request headers surface as task request headers via metadata
  const headers = cfg.requestHeaders
  if (!headers || typeof headers !== 'object') return
  for (const [key, value] of Object.entries(headers)) {
    if (!value) continue
    ;(md.headers ??= {})[key] = `${value}`
  }
}

function setV3Settings(md, settings, connection, plugin) {
  // the metadata settings key must be a JSON object; rspamd.ini has a string
  try {
    const parsed = JSON.parse(settings)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('not an object')
    }
    md.settings = parsed
  } catch (err) {
    connection.logerror(plugin, `ignoring request.settings: ${err.message}`)
  }
}

function getSmtpMessage(r) {
  if (!this.cfg.smtpMessage.enabled) return
  const messages = r?.data?.messages
  if (!messages || typeof messages !== 'object') return
  // rspamd's messages dict uses the protocol key 'smtp_message'
  return messages.smtp_message
}

function doRewrite(connection, data) {
  if (!this.cfg.rewriteSubject.enabled) return false
  if (data.action !== 'rewrite subject') return false

  const rspamdSubject = data.subject || this.cfg.subject
  const oldSubject = connection.transaction.header.get('Subject') || ''
  const newSubject = rspamdSubject.replace('%s', oldSubject)

  connection.transaction.removeHeader('Subject')
  connection.transaction.addHeader('Subject', newSubject)
}

function addDkimHeader(connection, data) {
  if (!this.cfg.dkim.enabled) return
  if (!data['dkim-signature']) return

  connection.transaction.addHeader('DKIM-Signature', data['dkim-signature'])
}

function doMilterHeaders(connection, data) {
  if (!this.cfg.rmilterHeaders.enabled) return
  if (!data?.milter) return

  const { removeHeaders, addHeaders } = data.milter
  const txn = connection.transaction

  if (removeHeaders) {
    for (const key of Object.keys(removeHeaders)) txn.removeHeader(key)
  }

  if (!addHeaders) return

  try {
    connection.logdebug(
      this,
      `milter.add_headers: ${JSON.stringify(addHeaders)}`,
    )
    for (const [key, value] of Object.entries(addHeaders)) {
      if (value == null) continue
      if (Array.isArray(value)) {
        for (const v of value) addMilterValue(txn, key, v)
      } else {
        addMilterValue(txn, key, value)
      }
    }
  } catch (err) {
    connection.logerror(this, `milter.add_headers error: ${err}`)
  }
}

function addMilterValue(txn, key, value) {
  if (value && typeof value === 'object') {
    txn.addHeader(key, value.value)
  } else {
    txn.addHeader(key, value)
  }
}

function getRequestClient(options) {
  if (options.socketPath) return http
  return options.protocol === 'https:' ? https : http
}

function rspamdDataPost(next, connection) {
  const plugin = this
  if (!connection.transaction) return next()
  if (!plugin.shouldCheck(connection)) return next()

  const start = Date.now()
  const ctx = makeRequestContext(plugin, connection, next)

  ctx.timer = setTimeout(
    () => onTimeout(plugin, connection, ctx),
    (plugin.cfg.main.timeout || plugin.timeout - 1) * 1000,
  )

  const options = plugin.getOptions(connection)

  if (wantsCheckv3(plugin.cfg)) {
    sendMultipartRequest(plugin, connection, ctx, options, start)
    return
  }

  connection.transaction.messageStream.pipe(
    startRequest(plugin, connection, ctx, options, start),
  )
  // pipe calls req.end() asynchronously
}

function startRequest(plugin, connection, ctx, options, start) {
  const requestClient = plugin.getRequestClient(options)
  ctx.req = requestClient.request(options, (res) => {
    let rawData = ''
    res.on('data', (chunk) => {
      rawData += chunk
    })
    res.on('end', () => onResponse(plugin, connection, ctx, rawData, start))
  })

  ctx.req.on('error', (err) => onRequestError(plugin, connection, ctx, err))
  return ctx.req
}

// /checkv3 request: multipart/form-data with a JSON metadata part and the
// raw message part. The body is buffered so it can be framed with a
// Content-Length and the closing boundary appended after the message stream
// ends.
function sendMultipartRequest(plugin, connection, ctx, options, start) {
  const boundary = `haraka-rspamd-${crypto.randomBytes(16).toString('hex')}`
  options.headers['Content-Type'] = `multipart/form-data; boundary=${boundary}`

  const metadata = JSON.stringify(plugin.getV3Metadata(connection))
  const chunks = [
    Buffer.from(
      `--${boundary}\r\n` +
        'Content-Disposition: form-data; name="metadata"\r\n' +
        'Content-Type: application/json\r\n\r\n' +
        `${metadata}\r\n` +
        `--${boundary}\r\n` +
        'Content-Disposition: form-data; name="message"\r\n' +
        'Content-Type: message/rfc822\r\n\r\n',
    ),
  ]

  const collector = new Writable({
    write(chunk, encoding, cb) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding))
      cb()
    },
  })
  collector.on('finish', () => {
    if (ctx.calledNext) return // timed out while collecting
    chunks.push(Buffer.from(`\r\n--${boundary}--\r\n`))
    const body = Buffer.concat(chunks)
    options.headers['Content-Length'] = body.length
    startRequest(plugin, connection, ctx, options, start).end(body)
  })
  collector.on('error', (err) => onRequestError(plugin, connection, ctx, err))
  connection.transaction.messageStream.pipe(collector)
}

function makeRequestContext(plugin, connection, next) {
  const ctx = { req: null, timer: null, calledNext: false }
  ctx.nextOnce = (code, msg) => {
    // unpipe() before destroy() — see haraka/message-stream#22.
    connection?.transaction?.messageStream?.unpipe()
    if (ctx.req) ctx.req.destroy()
    clearTimeout(ctx.timer)
    if (ctx.calledNext) return
    ctx.calledNext = true
    if (!connection?.transaction) return
    next(code, msg)
  }
  return ctx
}

function onTimeout(plugin, connection, ctx) {
  if (!connection?.transaction) return
  connection.transaction.results.add(plugin, { err: 'timeout' })
  if (plugin.cfg.defer.timeout)
    return ctx.nextOnce(DENYSOFT, 'Rspamd scan timeout')
  ctx.nextOnce()
}

function onRequestError(plugin, connection, ctx, err) {
  if (!connection?.transaction) return ctx.nextOnce() // client gone
  connection.transaction.results.add(plugin, { err: err.message })
  if (plugin.cfg.defer.error) return ctx.nextOnce(DENYSOFT, 'Rspamd scan error')
  ctx.nextOnce()
}

function onResponse(plugin, connection, ctx, rawData, start) {
  if (!connection.transaction) return ctx.nextOnce() // client gone

  const r = plugin.parseResponse(rawData, connection)
  if (!r?.data || !r.log) {
    if (plugin.cfg.defer.error)
      return ctx.nextOnce(DENYSOFT, 'Rspamd scan error')
    return ctx.nextOnce()
  }

  const action = plugin.handleRspamd(connection, r, start)
  ctx.nextOnce(...(action || []))
}

// handle a parsed response (annotate + decide action). I/O-free so inheriting
// plugins can reuse it; returns next() args ([] = CONT). haraka/Haraka#3604
function handleRspamd(connection, r, start) {
  if (!connection.transaction) return []

  r.log.emit = true // spit out a log entry
  if (start !== undefined) r.log.time = (Date.now() - start) / 1000
  connection.transaction.results.add(this, r.log)
  if (r.data.symbols)
    connection.transaction.results.add(this, { symbols: r.data.symbols })

  this.doRewrite(connection, r.data)

  const action = this.decideAction(connection, r)
  if (action) return action

  this.addDkimHeader(connection, r.data)
  this.doMilterHeaders(connection, r.data)
  this.addHeaders(connection, r.data)
  return []
}

function decideAction(connection, r) {
  const smtpMessage = this.getSmtpMessage(r)
  if (this.cfg.softReject.enabled && r.data.action === 'soft reject') {
    return [
      DENYSOFT,
      DSN.secUnauthorized(smtpMessage || this.cfg.softReject.message, 451),
    ]
  }
  if (this.wantsReject(connection, r.data)) {
    return [DENY, smtpMessage || this.cfg.reject.message]
  }
  return null
}

function shouldCheck(connection) {
  const check = this.cfg.check
  const remote = connection.remote
  const skipRules = [
    ['authed', !check.authenticated && connection.notes.authUser],
    ['relay', !check.relay && connection.relaying],
    ['local_ip', !check.localIp && remote.isLocal],
    // local IPs are a subset of private IPs — don't double-skip
    [
      'private_ip',
      !check.privateIp &&
        remote.isPrivate &&
        !(check.localIp && remote.isLocal),
    ],
  ]

  let result = true
  for (const [name, shouldSkip] of skipRules) {
    if (!shouldSkip) continue
    connection.transaction.results.add(this, { skip: name })
    result = false
  }
  return result
}

function wantsReject(connection, data) {
  if (data.action !== 'reject') return false
  const flag = connection.notes.authUser
    ? this.cfg.reject.authenticated
    : this.cfg.reject.spam
  return flag !== false
}

function wantsHeadersAdded(rspamdData) {
  if (this.cfg.main.addHeaders === 'never') return false
  if (this.cfg.main.addHeaders === 'always') return true

  // implicit add_headers=sometimes, based on rspamd response
  if (rspamdData.action === 'add header') return true
  return false
}

const scalarTypes = new Set(['boolean', 'number', 'string'])
const scalarKeys = ['action', 'is_skipped', 'required_score', 'score']
const collectionKeys = ['urls', 'emails', 'messages']

function getClean(data, connection) {
  const clean = { symbols: {} }

  for (const [key, sym] of Object.entries(data.symbols ?? {})) {
    // transform { name: KEY, score: VAL } -> { KEY: VAL }
    if (sym?.name && sym.score !== undefined) {
      clean.symbols[sym.name] = sym.score
    } else {
      connection.logerror(this, sym ?? key)
    }
  }

  for (const key of scalarKeys) {
    if (data[key] === undefined) continue
    if (scalarTypes.has(typeof data[key])) {
      clean[key] = data[key]
    } else {
      connection.loginfo(this, `skipping unhandled: ${typeof data[key]}`)
    }
  }

  // collapse to comma-separated strings so values get logged
  for (const key of collectionKeys) {
    const val = data[key]
    if (!val) continue
    if (Array.isArray(val)) {
      clean[key] = val.join(',')
    } else if (typeof val === 'object') {
      // dictionary form, e.g. messages: { smtp_message: '…' }
      clean[key] = Object.entries(val)
        .map(([k, v]) => `${k} : ${v}`)
        .join(',')
    }
  }

  return clean
}

function parseResponse(rawData, connection) {
  if (!rawData) return

  let data
  try {
    data = JSON.parse(rawData)
  } catch (err) {
    connection.transaction.results.add(this, {
      err: `parse failure: ${err.message}`,
    })
    return
  }

  const keys = Object.keys(data)
  if (keys.length === 0) return
  if (keys.length === 1 && data.error) {
    connection.transaction.results.add(this, { err: data.error })
    return
  }

  return {
    data,
    log: this.getClean(data, connection),
  }
}

function addHeaders(connection, data) {
  if (!this.wantsHeadersAdded(data)) return

  const { header, spambar } = this.cfg
  if (!header) return

  const txn = connection.transaction
  const values = {
    bar: makeSpamBar(data.score, spambar),
    report: formatSymbols(data.symbols),
    score: `${data.score}`,
  }
  for (const [key, name] of Object.entries(header)) {
    if (!name || values[key] === undefined) continue
    replaceHeader(txn, name, values[key])
  }
}

function replaceHeader(txn, name, value) {
  txn.removeHeader(name)
  txn.addHeader(name, value)
}

function makeSpamBar(score, spambar) {
  if (score >= 1) return (spambar.positive || '+').repeat(Math.floor(score))
  if (score <= -1) return (spambar.negative || '-').repeat(Math.floor(-score))
  return spambar.neutral || '/'
}

function formatSymbols(symbols) {
  const pretty = []
  for (const sym of Object.values(symbols ?? {})) {
    if (sym?.score) pretty.push(`${sym.name}(${sym.score})`)
  }
  return pretty.join(' ')
}

export { addDkimHeader, addHeaders, decideAction, doMilterHeaders, doRewrite, getClean, getOptions, getRequestClient, getSmtpMessage, getV3Metadata, handleRspamd, loadRspamdIni, parseResponse, register, rspamdDataPost, shouldCheck, wantsHeadersAdded, wantsReject }

const plugin = { addDkimHeader, addHeaders, decideAction, doMilterHeaders, doRewrite, getClean, getOptions, getRequestClient, getSmtpMessage, getV3Metadata, handleRspamd, loadRspamdIni, parseResponse, register, rspamdDataPost, shouldCheck, wantsHeadersAdded, wantsReject }
export default plugin
