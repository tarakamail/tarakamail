import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'

import dns from 'node:dns'

import DSN from '@tarakamail/core/dsn'
import tlds from '@tarakamail/core/tld'
import netUtils from '@tarakamail/core/net'
import utils from '@tarakamail/core/utils'




DSN.heloNotAscii = () =>
  DSN.create(
    501,
    'HELO/EHLO argument invalid - HELO hostname contains non-ASCII characters (RFC 5321 2.3.5), closing connection',
    5,
    4,
  )

const checks = [
  'matchRe', // List of regexps
  'bareIp', // HELO is bare IP (vs required Address Literal)
  'dynamic', // HELO hostname looks dynamic (dsl|dialup|etc...)
  'bigCompany', // Well known HELOs that must match rdns
  'validHostname', // HELO hostname is a legal DNS name
  'rdnsMatch', // HELO hostname matches rDNS
  'forwardDns', // HELO hostname resolves to the connecting IP
  'hostMismatch', // hostname differs between invocations
  // literal_mismatch is always registered
]

function register() {
  this.loadHeloChecksIni()

  if (this.cfg.check.protoMismatch) {
    // NOTE: these *must* run before init
    this.registerHook('helo', 'protoMismatchSmtp')
    this.registerHook('ehlo', 'protoMismatchEsmtp')
  }

  // Always run init
  this.registerHook('helo', 'init')
  this.registerHook('ehlo', 'init')

  for (const c of checks) {
    if (!this.cfg.check[c]) continue // disabled in config
    this.registerHook('helo', c)
    this.registerHook('ehlo', c)
  }

  // IP literal that doesn't match remote IP
  this.registerHook('helo', 'literalMismatch')
  this.registerHook('ehlo', 'literalMismatch')

  // Always emit a log entry
  this.registerHook('helo', 'emitLog')
  this.registerHook('ehlo', 'emitLog')

  if (this.cfg.check.matchRe) this.loadReFile()
}

function loadReFile() {
  const regexList = utils.validRegexes(
    this.config.get('helo.checks.regexps', 'list', () => {
      this.loadReFile()
    }),
  )
  // pre-compile the regexes
  this.cfg.listRe = new RegExp(`^(${regexList.join('|')})$`, 'i')
}

function loadHeloChecksIni() {
  const booleans = [
    '+skip.private_ip',
    '+skip.whitelist',
    '+skip.relaying',

    '-reject.literal_mismatch',
    '+check.proto_mismatch',
    '-reject.proto_mismatch',
  ]

  for (const c of checks) {
    booleans.push(`+check.${c}`)
    booleans.push(`-reject.${c}`)
  }

  this.cfg = this.config.get('helo.checks.ini', { booleans }, () => {
    this.loadHeloChecksIni()
  })

  const chk = this.cfg.check
  chk.literalMismatch = chk.literalMismatch ?? 2

  this.cfg.skip.tlds = (this.cfg.skip.tlds ?? []).map((tld) => tld.toLowerCase())

  // backwards compatible with old config file
  if (this.cfg.checkNoDot !== undefined) chk.validHostname = !!this.cfg.checkNoDot
  if (this.cfg.checkDynamic !== undefined) chk.dynamic = !!this.cfg.checkDynamic
  if (this.cfg.checkRawIp !== undefined) chk.bareIp = !!this.cfg.checkRawIp

  if (chk.mismatch !== undefined && chk.hostMismatch === undefined) {
    this.logerror('deprecated setting mismatch renamed to host_mismatch')
    chk.hostMismatch = chk.mismatch
  }
  if (this.cfg.reject.mismatch !== undefined && this.cfg.reject.mismatch) {
    this.logerror('deprecated setting mismatch renamed to host_mismatch')
    this.cfg.reject.hostMismatch = this.cfg.reject.mismatch
  }
}

function init(next, connection, helo) {
  // Preserve the FIRST helo so host_mismatch can compare later
  const cur = connection.results.get('helo.checks')
  if (!cur || cur.heloHost === undefined) {
    connection.results.add(this, { heloHost: helo })
  }

  next()
}

function shouldSkip(connection, testName) {
  if (
    connection.hello.host &&
    connection.results.has('helo.checks', '_skipHooks', testName)
  ) {
    this.logdebug(connection, `SKIPPING: ${testName}`)
    return true
  }
  connection.results.push(this, { _skipHooks: testName })

  if (this.cfg.skip.relaying && connection.relaying) {
    connection.results.add(this, { skip: `${testName}(relay)` })
    return true
  }

  if (this.cfg.skip.privateIp && connection.remote.isPrivate) {
    connection.results.add(this, { skip: `${testName}(private)` })
    return true
  }

  return false
}

function hostMismatch(next, connection, helo) {
  if (this.shouldSkip(connection, 'host_mismatch')) return next()

  const prevHelo = connection.results.get('helo.checks').heloHost
  if (!prevHelo) {
    connection.results.add(this, { skip: 'host_mismatch(1st)' })
    return next()
  }

  if (prevHelo === helo) {
    connection.results.add(this, { pass: 'host_mismatch' })
    return next()
  }

  const msg = `hostMismatch(${prevHelo} / ${helo})`
  connection.results.add(this, { fail: msg })
  if (!this.cfg.reject.hostMismatch) return next()

  next(DENY, `HELO host ${msg}`)
}

function validHostname(next, connection, helo) {
  if (this.shouldSkip(connection, 'valid_hostname')) return next()

  if (!helo) {
    connection.results.add(this, { fail: 'valid_hostname(empty)' })
    if (this.cfg.reject.validHostname) {
      return next(DENY, 'HELO host name invalid')
    }
    return next()
  }

  if (netUtils.isIpLiteral(helo)) {
    connection.results.add(this, { skip: 'valid_hostname(literal)' })
    return next()
  }

  let failed = false

  if (!/\./.test(helo)) {
    connection.results.add(this, { fail: 'valid_hostname(no_dot)' })
    if (this.cfg.reject.validHostname) {
      return next(DENY, 'HELO host must be a FQDN or address literal (RFC 5321 2.3.5)')
    }
    failed = true
  }

  // RFC 5321 2.3.5: the entire HELO hostname must be ASCII.
  if (!/^[\x20-\x7E]+$/.test(helo)) {
    connection.results.add(this, { fail: 'valid_hostname(not_ascii)' })
    if (this.cfg.reject.validHostname) {
      return next(DENY, DSN.heloNotAscii())
    }
    failed = true
  }

  // this will fail if TLD is invalid or hostname is a public suffix
  if (!tlds.getOrganizationalDomain(helo)) {
    const tld = helo.split(/\./).reverse()[0].toLowerCase()
    if (this.cfg.skip.tlds.includes(tld) || this.cfg.skip.tlds.includes(`.${tld}`)) {
      if (!failed) connection.results.add(this, { skip: `valid_hostname(${tld})` })
      return next()
    }
    connection.results.add(this, { fail: 'valid_hostname' })
    if (this.cfg.reject.validHostname) {
      return next(DENY, 'HELO host name invalid')
    }
    failed = true
  }

  if (!failed) connection.results.add(this, { pass: 'valid_hostname' })

  next()
}

function matchRe(next, connection, helo) {
  if (this.shouldSkip(connection, 'match_re')) return next()

  if (this.cfg.listRe?.test(helo)) {
    connection.results.add(this, { fail: 'match_re' })
    if (this.cfg.reject.matchRe) {
      return next(DENY, 'That HELO not allowed here')
    }
    return next()
  }
  connection.results.add(this, { pass: 'match_re' })
  next()
}

function rdnsMatch(next, connection, helo) {
  if (this.shouldSkip(connection, 'rdns_match')) return next()

  if (!helo) {
    connection.results.add(this, { fail: 'rdns_match(empty)' })
    return next()
  }

  if (netUtils.isIpLiteral(helo)) {
    connection.results.add(this, { fail: 'rdns_match(literal)' })
    return next()
  }

  const rHost = connection.remote.host
  if (rHost && helo === rHost) {
    connection.results.add(this, { pass: 'rdns_match' })
    return next()
  }

  const rdnsOd = tlds.getOrganizationalDomain(rHost)
  const heloOd = tlds.getOrganizationalDomain(helo)
  if (rdnsOd && heloOd && rdnsOd === heloOd) {
    connection.results.add(this, { pass: 'rdns_match(org_dom)' })
    return next()
  }

  connection.results.add(this, { fail: 'rdns_match' })
  if (this.cfg.reject.rdnsMatch) {
    return next(DENY, 'HELO host does not match rDNS')
  }
  next()
}

function bareIp(next, connection, helo) {
  if (this.shouldSkip(connection, 'bare_ip')) return next()

  // RFC 2821, 4.1.1.1  Address literals must be in brackets
  // RAW IPs must be formatted: "[1.2.3.4]" not "1.2.3.4" in HELO
  if (netUtils.getIpanyRe('^(?:IPv6:)?', '$', '').test(helo)) {
    connection.results.add(this, { fail: 'bare_ip(invalid literal)' })
    if (this.cfg.reject.bareIp) {
      return next(DENY, 'Invalid address format in HELO')
    }
    return next()
  }

  connection.results.add(this, { pass: 'bare_ip' })
  next()
}

function dynamic(next, connection, helo) {
  if (this.shouldSkip(connection, 'dynamic')) return next()

  // Skip if no dots or an IP literal or address
  if (!/\./.test(helo)) {
    connection.results.add(this, { skip: 'dynamic(no dots)' })
    return next()
  }

  if (netUtils.getIpanyRe('^\\[?(?:IPv6:)?', '\\]?$', '').test(helo)) {
    connection.results.add(this, { skip: 'dynamic(literal)' })
    return next()
  }

  if (netUtils.isIpInStr(connection.remote.ip, helo)) {
    connection.results.add(this, { fail: 'dynamic' })
    if (this.cfg.reject.dynamic) {
      return next(DENY, 'HELO is dynamic')
    }
    return next()
  }

  connection.results.add(this, { pass: 'dynamic' })
  next()
}

function bigCompany(next, connection, helo) {
  if (this.shouldSkip(connection, 'big_company')) return next()

  if (netUtils.isIpLiteral(helo)) {
    connection.results.add(this, { skip: 'big_co(literal)' })
    return next()
  }

  if (!this.cfg.bigco) {
    connection.results.add(this, { err: 'big_co(config missing)' })
    return next()
  }

  if (!this.cfg.bigco[helo]) {
    connection.results.add(this, { pass: 'big_co(not)' })
    return next()
  }

  const rdns = connection.remote.host
  if (!rdns || rdns === 'Unknown' || rdns === 'DNSERROR') {
    connection.results.add(this, { fail: 'big_co(rDNS)' })
    if (this.cfg.reject.bigCompany) {
      return next(DENY, 'Big company w/o rDNS? Unlikely.')
    }
    return next()
  }

  const allowedRdns = this.cfg.bigco[helo].split(/,/)
  for (const allow of allowedRdns) {
    const re = new RegExp(`(?:^|\\.)${allow.replaceAll('.', '\\.')}$`)
    if (re.test(rdns)) {
      connection.results.add(this, { pass: 'big_co' })
      return next()
    }
  }

  connection.results.add(this, { fail: 'big_co' })
  if (this.cfg.reject.bigCompany) {
    return next(DENY, 'You are not who you say you are')
  }
  next()
}

function literalMismatch(next, connection, helo) {
  if (this.shouldSkip(connection, 'literal_mismatch')) return next()

  const literal = netUtils.getIpanyRe('^\\[(?:IPv6:)?', '\\]$', '').exec(helo)
  if (!literal) {
    connection.results.add(this, { pass: 'literal_mismatch' })
    return next()
  }

  const lmmMode = parseInt(this.cfg.check.literalMismatch, 10)
  const heloIp = literal[1]
  if (lmmMode > 2 && netUtils.isPrivateIp(heloIp)) {
    connection.results.add(this, { pass: 'literal_mismatch(private)' })
    return next()
  }

  if (lmmMode > 1) {
    if (netUtils.sameIpv4Network(connection.remote.ip, [heloIp])) {
      connection.results.add(this, { pass: 'literal_mismatch' })
      return next()
    }

    connection.results.add(this, { fail: 'literal_mismatch' })
    if (this.cfg.reject.literalMismatch === true) {
      return next(DENY, 'HELO IP literal not in the same /24 as your IP address')
    }
    return next()
  }

  if (heloIp === connection.remote.ip) {
    connection.results.add(this, { pass: 'literal_mismatch' })
    return next()
  }

  connection.results.add(this, { fail: 'literal_mismatch' })
  if (this.cfg.reject.literalMismatch === true) {
    return next(DENY, 'HELO IP literal does not match your IP address')
  }
  next()
}

async function forwardDns(next, connection, helo) {
  if (this.shouldSkip(connection, 'forward_dns')) return next()
  if (!this.cfg.check.validHostname) {
    connection.results.add(this, {
      err: 'forward_dns(valid_hostname disabled)',
    })
    return next()
  }

  if (netUtils.isIpLiteral(helo)) {
    connection.results.add(this, { skip: 'forward_dns(literal)' })
    return next()
  }

  if (!connection.results.has('helo.checks', 'pass', /^valid_hostname/)) {
    connection.results.add(this, { fail: 'forward_dns(invalid_hostname)' })
    if (this.cfg.reject.forwardDns) {
      return next(DENY, 'Invalid HELO host cannot achieve forward DNS match')
    }
    return next()
  }

  try {
    const ips = await this.getARecords(helo)
    if (!ips || ips?.length === 0) {
      connection.results.add(this, { fail: 'forward_dns(no ips)' })
      return next()
    }

    connection.results.add(this, { ips })
    if (ips.includes(connection.remote.ip)) {
      connection.results.add(this, { pass: 'forward_dns' })
      return next()
    }

    // some valid hosts (facebook.com, hotmail.com) use a generic HELO
    // hostname that resolves but doesn't contain the IP that is
    // connecting. If their rDNS passed, and their HELO hostname is in
    // the same domain, consider it close enough.
    if (connection.results.has('helo.checks', 'pass', /^rdns_match/)) {
      const heloOd = tlds.getOrganizationalDomain(helo)
      const rdnsOd = tlds.getOrganizationalDomain(connection.remote.host)
      if (heloOd && heloOd === rdnsOd) {
        connection.results.add(this, { pass: 'forward_dns(domain)' })
        return next()
      }
      connection.results.add(this, { msg: `od miss: ${heloOd}, ${rdnsOd}` })
    }

    connection.results.add(this, { fail: 'forward_dns(no IP match)' })
    if (this.cfg.reject.forwardDns) {
      return next(DENY, 'HELO host has no forward DNS match')
    }
    next()
  } catch (err) {
    // get_a_records tolerates "no such host" codes by returning []; only a
    // fatal lookup error (e.g. timeout) reaches here, with its code intact
    connection.results.add(this, { fail: `forward_dns(${err.code})` })
    if (err.code === dns.TIMEOUT && this.cfg.reject.forwardDns) {
      return next(DENYSOFT, 'DNS timeout resolving your HELO hostname')
    }
    connection.results.add(this, {
      err: `forward_dns(${err.message})`,
      emitLogLevel: 'warn',
    })
    next()
  }
}

function protoMismatch(next, connection, helo, proto) {
  if (this.shouldSkip(connection, 'proto_mismatch')) return next()

  if (!connection.results.get('helo.checks')?.heloHost) return next()

  if (
    (connection.esmtp && proto === 'smtp') ||
    (!connection.esmtp && proto === 'esmtp')
  ) {
    connection.results.add(this, { fail: `proto_mismatch(${proto})` })
    if (this.cfg.reject.protoMismatch) {
      return next(DENY, `${proto === 'smtp' ? 'HELO' : 'EHLO'} protocol mismatch`)
    }
  }

  next()
}

function protoMismatchSmtp(next, connection, helo) {
  this.protoMismatch(next, connection, helo, 'smtp')
}

function protoMismatchEsmtp(next, connection, helo) {
  this.protoMismatch(next, connection, helo, 'esmtp')
}

function emitLog(next, connection) {
  // Spits out an INFO log entry. Default looks like this:
  // [helo.checks] helo_host: [182.212.17.35], fail:big_co(rDNS) rdns_match(literal), pass:valid_hostname, match_re, bare_ip, literal_mismatch, mismatch, skip:dynamic(literal), valid_hostname(literal)
  //
  // Although sometimes useful, that's a bit verbose. I find that I'm rarely
  // interested in the passes, the helo_host is already logged elsewhere,
  // and so I set this in config/results.ini:
  //
  // [helo.checks]
  // order=fail,pass,msg,err,skip
  // hide=helo_host,multi,pass
  //
  // Thus set, my log entries look like this:
  //
  // [UUID] [helo.checks] fail:rdns_match
  // [UUID] [helo.checks]
  // [UUID] [helo.checks] fail:dynamic
  connection.loginfo(this, connection.results.collate(this))
  next()
}

async function getARecords(host) {
  if (!/\./.test(host)) {
    // a single label is not a host name
    const e = new Error('invalid hostname')
    e.code = dns.NOTFOUND
    throw e
  }

  // fully qualify, to ignore any search options in /etc/resolv.conf
  if (!/\.$/.test(host)) host = `${host}.`

  const { addrs, errors } = await netUtils.getHostIPs(host)
  const ips = [...new Set(addrs)]

  // "no such host" codes just mean no forward DNS; surface a fatal lookup
  // error (e.g. timeout) only when we found no addresses at all
  const tolerated = [dns.NODATA, dns.NOTFOUND, dns.SERVFAIL]
  const fatal = errors.find((e) => !tolerated.includes(e.code))
  if (!ips.length && fatal) throw fatal

  return ips
}

export { bareIp, bigCompany, dynamic, emitLog, forwardDns, getARecords, hostMismatch, init, literalMismatch, loadHeloChecksIni, loadReFile, matchRe, protoMismatch, protoMismatchEsmtp, protoMismatchSmtp, rdnsMatch, register, shouldSkip, validHostname }

const plugin = { bareIp, bigCompany, dynamic, emitLog, forwardDns, getARecords, hostMismatch, init, literalMismatch, loadHeloChecksIni, loadReFile, matchRe, protoMismatch, protoMismatchEsmtp, protoMismatchSmtp, rdnsMatch, register, shouldSkip, validHostname }
export default plugin
