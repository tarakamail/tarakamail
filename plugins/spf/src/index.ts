import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/constants'

import { SPF } from './lib/spf'

import netUtils from '@tarakamail/net-utils'
import DSN from '@tarakamail/dsn'
// spf


function register() {
  // Override logging in SPF module
  SPF.prototype.logDebug = (str) => this.logdebug(str)

  this.loadSpfIni()

  this.registerHook('helo', 'helo_spf')
  this.registerHook('ehlo', 'helo_spf')
}

function loadSpfIni() {
  this.nu = netUtils // so tests can set public_ip
  this.SPF = SPF

  this.cfg = this.config.get(
    'spf.ini',
    {
      booleans: [
        '-defer.helo_temperror',
        '-defer.mfrom_temperror',

        '-defer_relay.helo_temperror',
        '-defer_relay.mfrom_temperror',

        '-deny.helo_none',
        '-deny.helo_softfail',
        '-deny.helo_fail',
        '-deny.helo_permerror',
        '-deny.mfrom_none',
        '-deny.mfrom_softfail',
        '-deny.mfrom_fail',
        '-deny.mfrom_permerror',
        '-deny.openspf_text',

        '-deny_relay.helo_none',
        '-deny_relay.helo_softfail',
        '-deny_relay.helo_fail',
        '-deny_relay.helo_permerror',
        '-deny_relay.mfrom_none',
        '-deny_relay.mfrom_softfail',
        '-deny_relay.mfrom_fail',
        '-deny_relay.mfrom_permerror',
        '-deny_relay.openspf_text',

        '-skip.relaying',
        '-skip.auth',
      ],
    },
    () => this.loadSpfIni(),
  )

  if (!this.cfg.relay) this.cfg.relay = { context: 'sender' }
  this.cfg.lookupTimeout = this.cfg.main.lookupTimeout || this.timeout - 1
  // Per-DNS-query timeout (seconds). Smaller than lookup_timeout lets a
  // single slow/black-holed query fail without burning the whole hook.
  this.cfg.dnsTimeout =
    this.cfg.main.dnsTimeout || Math.max(1, this.cfg.lookupTimeout - 1)
}

function _configureSpf(spf, connection) {
  spf.dnsTimeoutMs = this.cfg.dnsTimeout * 1000
  // RFC 7208 §7.3: %{p} macro expands to a validated PTR name. Reuse
  // the fcrdns plugin's forward-confirmed list if available; fall
  // back to "unknown" otherwise.
  const fcrdns = connection?.results?.get?.('fcrdns')
  if (fcrdns?.fcrdns?.length) spf.pName = fcrdns.fcrdns[0]
  return spf
}

async function heloSpf(next, connection, helo) {
  // bypass auth'ed or relay'ing hosts
  const skipReason = this.skipHosts(connection)
  if (skipReason) {
    connection.results.add(this, { skip: `helo(${skipReason})` })
    return next()
  }

  if (connection.remote.isPrivate) {
    connection.results.add(this, { skip: 'helo(private_ip)' })
    return next()
  }

  // RFC 7208 §2.3: SPF clients must be prepared for the HELO
  // identity to be malformed or an IP address literal.
  if (netUtils.isIpLiteral(helo)) {
    connection.results.add(this, { skip: 'helo(ip_literal)' })
    return next()
  }

  // avoid 2nd EHLO evaluation if EHLO host is identical
  const results = connection.results.get(this)
  if (results && results.domain === helo) return next()

  let timeout = false
  const spf = this._configureSpf(new SPF(), connection)
  const timer = setTimeout(() => {
    timeout = true
    connection.loginfo(this, 'timeout')
    next()
  }, this.cfg.lookupTimeout * 1000)
  timer.unref()

  try {
    const result = await spf.checkHost(connection.remote.ip, helo, null)
    if (timer) clearTimeout(timer)
    if (timeout) return
    const host = connection.hello.host
    this.logResult(
      connection,
      'helo',
      host,
      `postmaster@${host}`,
      spf.result(result),
    )

    connection.notes.spfHelo = result // used between hooks
    connection.results.add(this, {
      scope: 'helo',
      result: spf.result(result),
      domain: host,
      emit: true,
    })
    if (spf.result(result) === 'Pass')
      connection.results.add(this, { pass: host })
  } catch (err) {
    connection.logerror(this, err)
  }
  next()
}

async function hookMail(next, connection, params) {
  const txn = connection?.transaction
  if (!txn) return next()

  const skipReason = this.skipHosts(connection)
  if (skipReason) {
    txn.results.add(this, { skip: `host(${skipReason})` })
    return next(CONT, `skipped because host(${skipReason})`)
  }

  if (connection.remote?.isPrivate) {
    if (!connection.relaying) return next()
    if (this.cfg.relay?.context !== 'myself') {
      txn.results.add(this, { skip: 'host(private_ip)' })
      return next(CONT, 'envelope from private IP space')
    }
  }

  const mfrom = params[0].address
  const host = params[0].host
  let spf = this._configureSpf(new SPF(), connection)
  let authResult

  if (connection.notes?.spfHelo) {
    const hResult = connection.notes.spfHelo
    const hHost = connection.hello?.host
    this.saveToHeader(connection, spf, hResult, mfrom, hHost, 'helo')

    if (!host) {
      // Use results from HELO if the return-path is null
      authResult = spf.result(hResult).toLowerCase()
      connection.authResults(`spf=${authResult} smtp.helo=${hHost}`)

      const sender = `<> via ${hHost}`
      return this.returnResults(
        next,
        connection,
        spf,
        'helo',
        hResult,
        sender,
      )
    }
  }

  if (!host) return next() // null-sender

  let timeout = false
  const timer = setTimeout(() => {
    timeout = true
    connection.loginfo(this, 'timeout')
    next()
  }, this.cfg.lookupTimeout * 1000)
  timer.unref()

  spf.helo = connection.hello?.host

  const chCb = (err, result, ip) => {
    if (timer) clearTimeout(timer)
    if (timeout) return
    if (err) {
      connection.logerror(this, err)
      return next()
    }

    this.logResult(
      connection,
      'mfrom',
      host,
      mfrom,
      spf.result(result),
      ip || connection.remote.ip,
    )
    this.saveToHeader(
      connection,
      spf,
      result,
      mfrom,
      host,
      'mailfrom',
      ip || connection.remote.ip,
    )

    authResult = spf.result(result).toLowerCase()
    connection.authResults(`spf=${authResult} smtp.mailfrom=${host}`)

    txn.notes.spfMailResult = spf.result(result)
    txn.notes.spfMailRecord = spf.spfRecord
    txn.results.add(this, {
      scope: 'mfrom',
      result: spf.result(result),
      domain: host,
      emit: true,
    })
    if (spf.result(result) === 'Pass')
      connection.results.add(this, { pass: host })
    this.returnResults(next, connection, spf, 'mfrom', result, mfrom)
  }

  try {
    // Always check the client IP first. A relay could be sending inbound mail
    // from a non-local domain, which could case an incorrect SPF Fail result
    // if we check the public IP first. Only check the public IP if the
    // client IP returns a result other than 'Pass'.
    const result = await spf.checkHost(connection.remote.ip, host, mfrom)
    // typical inbound (!relay)
    if (!connection.relaying) return chCb(null, result)

    // outbound (relaying), context=sender
    if (this.cfg.relay.context === 'sender') return chCb(null, result)

    // outbound (relaying), context=myself
    const myPublicIp = await netUtils.getPublicIp()
    const spfResult = result ? spf.result(result).toLowerCase() : undefined
    if (spfResult && spfResult !== 'pass') {
      if (!myPublicIp) return chCb(new Error('failed to discover public IP'))
      spf = this._configureSpf(new SPF(), connection)
      const r = await spf.checkHost(myPublicIp, host, mfrom)
      return chCb(null, r, myPublicIp)
    }
    chCb(null, result, connection.remote.ip)
  } catch (err) {
    chCb(err)
  }
}

function logResult(connection, scope, host, mfrom, result, ip) {
  const showIp = ip || connection.remote.ip
  connection.loginfo(
    this,
    `identity=${scope} ip=${showIp} domain="${host}" mfrom=<${mfrom}> result=${result}`,
  )
}

function returnResults(
  next,
  connection,
  spf,
  scope,
  result,
  sender,
) {
  const msgpre = scope === 'helo' ? `sender ${sender}` : `sender <${sender}>`
  const deny = connection.relaying ? 'deny_relay' : 'deny'
  const defer = connection.relaying ? 'defer_relay' : 'defer'
  const senderId = scope === 'helo' ? connection.helloHost : sender
  const openspfUrl = `http://www.openspf.org/Why?s=${scope}&id=${senderId}&ip=${connection.remote.ip}`
  let text
  switch (result) {
    case spf.spfNone:
      if (this.cfg[deny][`${scope}_none`]) {
        text = this.cfg[deny].openspfText
          ? DSN.secUnauthorized(openspfUrl)
          : `${msgpre} SPF record not found`
        return next(DENY, text)
      }
      return next()
    case spf.spfNeutral:
    case spf.spfPass:
      return next()
    case spf.spfSoftfail:
      if (this.cfg[deny][`${scope}_softfail`]) {
        text = this.cfg[deny].openspfText
          ? DSN.secSpfFail(openspfUrl)
          : `${msgpre} SPF SoftFail`
        return next(DENY, text)
      }
      return next()
    case spf.spfFail:
      if (this.cfg[deny][`${scope}_fail`]) {
        text = this.cfg[deny].openspfText
          ? DSN.secSpfFail(openspfUrl)
          : `${msgpre} SPF Fail`
        return next(DENY, text)
      }
      return next()
    case spf.spfTemperror:
      if (this.cfg[defer][`${scope}_temperror`]) {
        return next(
          DENYSOFT,
          DSN.secSpfError(`${msgpre} SPF Temporary Error`),
        )
      }
      return next()
    case spf.spfPermerror:
      if (this.cfg[deny][`${scope}_permerror`]) {
        return next(DENY, DSN.secSpfFail(`${msgpre} SPF Permanent Error`))
      }
      return next()
    default:
      connection.logerror(this, `unknown result code=${result}`)
      return next()
  }
}

let saveToHeader = (connection, spf, result, mfrom, host, id, ip) => {
  if (!connection?.transaction) return

  const des = result === spf.spfPass ? 'designates' : 'does not designate'
  const identity = `identity=${id}; client-ip=${ip || connection.remote.ip}`
  connection.transaction.addLeadingHeader(
    'Received-SPF',
    `${spf.result(result)}\r
\t(domain of ${host} ${des} ${connection.remote.ip} as permitted sender)\r
\treceiver=${connection.local.host};\r
\t${identity} helo=${connection.hello.host};\r
\tenvelope-from=<${mfrom}>`,
  )
}

function skipHosts(connection) {
  const skip = this?.cfg?.skip
  if (skip) {
    if (skip.relaying && connection.relaying) return 'relay'
    if (skip.auth && connection.notes.authUser) return 'auth'
  }
}

export { SPF, _configureSpf, heloSpf, hookMail, loadSpfIni, logResult, register, returnResults, saveToHeader, skipHosts }

const plugin = { SPF, _configureSpf, heloSpf, hookMail, loadSpfIni, logResult, register, returnResults, saveToHeader, skipHosts }
export default plugin
