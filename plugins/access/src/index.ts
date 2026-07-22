import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'

import { parseHeader } from '@tarakamail/core/address'

import tlds from '@tarakamail/core/tld'

import netUtils from '@tarakamail/core/net'
import utils from '@tarakamail/core/utils'
// access plugin


function register() {
  this.initConfig() // init this.cfg
  this.initLists()
  this.loadAccessIni() // update with *.ini settings

  for (const c of ['black', 'white']) {
    for (const p in this.cfg[c]) {
      this.loadFile(c, p)
    }
    for (const p in this.cfg.re[c]) {
      this.loadReFile(c, p)
    }
  }

  if (this.cfg.check.conn) {
    this.registerHook('connect', 'rdns_access')
  }
  if (this.cfg.check.mail) {
    this.registerHook('mail', 'mail_from_access')
  }
  if (this.cfg.check.rcpt) {
    this.registerHook('rcpt', 'rcpt_to_access')
  }

  if (this.cfg.check.any) {
    this.loadDomainFile('domain', 'any')
    for (const hook of ['connect', 'helo', 'ehlo', 'mail', 'rcpt']) {
      this.registerHook(hook, 'any')
    }
    this.registerHook('data_post', 'data_any')
  }
}

function initConfig() {
  this.cfg = {
    denyMsg: {
      conn: 'You are not allowed to connect',
      mail: 'That sender cannot send mail here',
      rcpt: 'That recipient is not allowed',
    },
    domain: {
      any: 'access.domains',
    },
    white: {
      conn: 'connect.rdns_access.whitelist',
      mail: 'mail_from.access.whitelist',
      rcpt: 'rcpt_to.access.whitelist',
    },
    black: {
      conn: 'connect.rdns_access.blacklist',
      mail: 'mail_from.access.blacklist',
      rcpt: 'rcpt_to.access.blacklist',
    },
    re: {
      black: {
        conn: 'connect.rdns_access.blacklist_regex',
        mail: 'mail_from.access.blacklist_regex',
        rcpt: 'rcpt_to.access.blacklist_regex',
      },
      white: {
        conn: 'connect.rdns_access.whitelist_regex',
        mail: 'mail_from.access.whitelist_regex',
        rcpt: 'rcpt_to.access.whitelist_regex',
      },
    },
  }
}

function loadAccessIni() {
  const cfg = this.config.get(
    'access.ini',
    {
      booleans: [
        '+check.any',
        '+check.conn',
        '+check.mail',
        '+check.rcpt',
        '-rcpt.accept',
      ],
    },
    () => {
      this.loadAccessIni()
    },
  )

  this.cfg.check = cfg.check
  if (cfg.denyMsg) {
    Object.assign(this.cfg.denyMsg, cfg.denyMsg)
  }

  this.cfg.rcpt = cfg.rcpt

  // backwards compatibility with the rdns_access, mail_from.access, and
  // rcpt_to.access plugins this one replaced
  const compatFiles = {
    mail: 'mail_from.access.ini',
    rcpt: 'rcpt_to.access.ini',
    conn: 'connect.rdns_access.ini',
  }
  for (const [phase, file] of Object.entries(compatFiles)) {
    const compat = this.config.get(file)
    if (compat?.general?.denyMsg) {
      this.cfg.denyMsg[phase] = compat.general.denyMsg
    }
  }
}

function initLists() {
  // null-prototype maps prevent prototype pollution from config-file entries
  // (e.g. an entry of `__proto__` cannot reach Object.prototype)
  const bag = () => Object.create(null)
  this.list = {
    black: { conn: bag(), mail: bag(), rcpt: bag() },
    white: { conn: bag(), mail: bag(), rcpt: bag() },
    domain: { any: bag() },
  }
  this.listRe = {
    black: bag(),
    white: bag(),
  }
}

const invalidHosts = new Set([
  undefined,
  null,
  '',
  'DNSERROR',
  'Unknown',
  'NXDOMAIN',
])

function getDomain(hook, connection, params) {
  switch (hook) {
    case 'connect':
      if (invalidHosts.has(connection.remote.host)) return
      return connection.remote.host
    case 'helo':
    case 'ehlo':
      if (netUtils.isIpLiteral(params)) return
      return params
    case 'mail':
    case 'rcpt':
      return params?.[0]?.host
  }
  return
}

function anyWhitelist(
  connection,
  hook,
  params,
  domain,
  orgDomain,
) {
  if (['mail', 'rcpt'].includes(hook)) {
    const email = params?.[0]?.address
    if (email && this.inList('domain', 'any', `!${email}`)) return true
  }

  if (this.inList('domain', 'any', `!${orgDomain}`)) return true
  if (this.inList('domain', 'any', `!${domain}`)) return true

  return false
}

function any(next, connection, params) {
  if (!this.cfg.check.any) return next()

  const hook = connection.hook
  if (!hook) {
    connection.logerror(this, 'hook detection failed')
    return next()
  }

  // step 1: get a domain name from whatever info is available
  const domain = this.getDomain(hook, connection, params)
  if (!domain) {
    connection.logdebug(this, `domain detect failed on hook: ${hook}`)
    return next()
  }
  if (!/\./.test(domain)) {
    connection.results.add(this, {
      fail: `invalid domain: ${domain}`,
      emit: true,
    })
    return next()
  }

  const orgDomain = tlds.getOrganizationalDomain(domain)
  if (!orgDomain) {
    connection.loginfo(this, `no org domain from ${domain}`)
    return next()
  }

  const file = this.cfg.domain.any

  // step 2: check for whitelist
  if (this.anyWhitelist(connection, hook, params, domain, orgDomain)) {
    const whiteResults = {
      pass: `${hook}:${file}`,
      whitelist: true,
      emit: true,
    }
    connection.results.add(this, whiteResults)
    return next()
  }

  // step 3: check for blacklist
  if (this.inList('domain', 'any', orgDomain)) {
    connection.results.add(this, {
      fail: `${file}(${orgDomain})`,
      blacklist: true,
      emit: true,
    })
    return next(DENY, 'You are not welcome here.')
  }

  connection.results.add(this, { msg: `unlisted(${hook}:any)` })
  next()
}

function rdnsStoreResults(connection, color, file) {
  switch (color) {
    case 'white':
      connection.results.add(this, { whitelist: true, pass: file, emit: true })
      break
    case 'black':
      connection.results.add(this, { fail: file, emit: true })
      break
  }
}

function rdnsIsListed(connection, color) {
  const addrs = [connection.remote.ip, connection.remote.host]

  for (let addr of addrs) {
    if (!addr) continue // empty rDNS host
    addr = addr.toLowerCase()

    let file = this.cfg[color].conn
    connection.logdebug(this, `checking ${addr} against ${file}`)

    if (this.inList(color, 'conn', addr)) {
      this.rdnsStoreResults(connection, color, file)
      return true
    }

    file = this.cfg.re[color].conn
    connection.logdebug(this, `checking ${addr} against ${file}`)
    if (this.inReList(color, 'conn', addr, connection)) {
      this.rdnsStoreResults(connection, color, file)
      return true
    }
  }

  return false
}

function rdnsAccess(next, connection) {
  if (!this.cfg.check.conn) return next()

  if (this.rdnsIsListed(connection, 'white')) return next()

  const denyMsg = `${connection.remote.host} [${connection.remote.ip}] ${this.cfg.denyMsg.conn}`
  if (this.rdnsIsListed(connection, 'black'))
    return next(DENYDISCONNECT, denyMsg)

  connection.results.add(this, { msg: 'unlisted(conn)' })
  next()
}

function mailFromAccess(next, connection, params) {
  if (!this.cfg.check.mail) return next()

  const mailFrom = params?.[0]?.address
  if (!mailFrom) {
    connection.transaction.results.add(this, {
      skip: 'null sender',
      emit: true,
    })
    return next()
  }

  // address whitelist checks
  let file = this.cfg.white.mail
  connection.logdebug(this, `checking ${mailFrom} against ${file}`)
  if (this.inList('white', 'mail', mailFrom)) {
    connection.transaction.results.add(this, { pass: file, emit: true })
    return next()
  }

  file = this.cfg.re.white.mail
  connection.logdebug(this, `checking ${mailFrom} against ${file}`)
  if (this.inReList('white', 'mail', mailFrom, connection)) {
    connection.transaction.results.add(this, { pass: file, emit: true })
    return next()
  }

  // address blacklist checks
  file = this.cfg.black.mail
  if (this.inList('black', 'mail', mailFrom)) {
    connection.transaction.results.add(this, { fail: file, emit: true })
    return next(DENY, `${mailFrom} ${this.cfg.denyMsg.mail}`)
  }

  file = this.cfg.re.black.mail
  connection.logdebug(this, `checking ${mailFrom} against ${file}`)
  if (this.inReList('black', 'mail', mailFrom, connection)) {
    connection.transaction.results.add(this, { fail: file, emit: true })
    return next(DENY, `${mailFrom} ${this.cfg.denyMsg.mail}`)
  }

  connection.transaction.results.add(this, { msg: 'unlisted(mail)' })
  next()
}

function rcptToAccess(next, connection, params) {
  if (!this.cfg.check.rcpt) return next()

  const passStatus = this.cfg.rcpt.accept ? OK : undefined

  const rcptTo = params?.[0]?.address

  // address whitelist checks
  if (!rcptTo) {
    connection.transaction.results.add(this, {
      skip: 'null rcpt',
      emit: true,
    })
    return next()
  }

  let file = this.cfg.white.rcpt
  if (this.inList('white', 'rcpt', rcptTo)) {
    connection.transaction.results.add(this, { pass: file, emit: true })
    return next(passStatus)
  }

  file = this.cfg.re.white.rcpt
  if (this.inReList('white', 'rcpt', rcptTo, connection)) {
    connection.transaction.results.add(this, { pass: file, emit: true })
    return next(passStatus)
  }

  // address blacklist checks
  file = this.cfg.black.rcpt
  if (this.inList('black', 'rcpt', rcptTo)) {
    connection.transaction.results.add(this, { fail: file, emit: true })
    return next(DENY, `${rcptTo} ${this.cfg.denyMsg.rcpt}`)
  }

  file = this.cfg.re.black.rcpt
  if (this.inReList('black', 'rcpt', rcptTo, connection)) {
    connection.transaction.results.add(this, { fail: file, emit: true })
    return next(DENY, `${rcptTo} ${this.cfg.denyMsg.rcpt}`)
  }

  connection.transaction.results.add(this, { msg: 'unlisted(rcpt)' })
  next()
}

function dataAny(next, connection) {
  const hdrFrom = connection.transaction.header.getDecoded('From')
  if (!hdrFrom) {
    connection.transaction.results.add(this, { fail: 'data(missing_from)' })
    return next()
  }

  let hdrAddr
  try {
    hdrAddr = parseHeader(hdrFrom)[0]
  } catch {
    /* hdr_addr stays undefined */
  }
  if (!hdrAddr) {
    connection.transaction.results.add(this, {
      fail: `data(unparsable_from:${hdrFrom})`,
    })
    return next()
  }

  const hdrDom = tlds.getOrganizationalDomain(hdrAddr.host)
  if (!hdrDom) {
    connection.transaction.results.add(this, {
      fail: `data(no_od_from:${hdrAddr})`,
    })
    return next()
  }

  const file = this.cfg.domain.any
  if (this.inList('domain', 'any', `!${hdrDom}`)) {
    connection.results.add(this, { pass: file, whitelist: true, emit: true })
    return next()
  }

  if (this.inList('domain', 'any', hdrDom)) {
    connection.results.add(this, {
      fail: `${file}(${hdrDom})`,
      blacklist: true,
      emit: true,
    })
    return next(DENY, 'Email from that domain is not accepted here.')
  }

  connection.results.add(this, { msg: 'unlisted(any)' })
  next()
}

function inList(type, phase, address) {
  if (this.list[type][phase] === undefined) {
    this.logdebug(`phase not defined: ${phase}`)
    return false
  }
  if (!address) return false
  if (this.list[type][phase][address.toLowerCase()]) return true
  return false
}

function inReList(type, phase, address, connection) {
  const regexes = this.listRe[type][phase]
  if (!regexes?.length) return false

  const log = connection
    ? (m) => connection.logdebug(this, m)
    : (m) => this.logdebug(m)

  for (const re of regexes) {
    if (re.test(address)) {
      log(`matched ${address} against ${re.source}`)
      return true
    }
  }
  log(`no match for ${address} in ${type}/${phase}`)
  return false
}

function loadFile(type, phase) {
  if (!this.cfg.check[phase]) {
    this.logdebug(`skipping ${this.cfg[type][phase]}`)
    return
  }

  const fileName = this.cfg[type][phase]

  // load config with a self-referential callback
  const list = this.config.get(fileName, 'list', () => {
    this.loadFile(type, phase)
  })

  // toLower when loading spends a fraction of a second at load time
  // to save millions of seconds during run time.
  const listAsHash = Object.create(null) // null-proto: see init_lists
  for (const entry of list) {
    listAsHash[entry.toLowerCase()] = true
  }
  this.list[type][phase] = listAsHash
}

function loadReFile(type, phase) {
  if (!this.cfg.check[phase]) {
    this.logdebug(`skipping ${this.cfg.re[type][phase]}`)
    return
  }

  const regexList = utils.validRegexes(
    this.config.get(this.cfg.re[type][phase], 'list', () => {
      this.loadReFile(type, phase)
    }),
  )

  if (regexList.length === 0) {
    this.logdebug(`empty file: ${this.cfg.re[type][phase]}`)
    this.listRe[type][phase] = []
    return
  }

  // compile the regexes at the designated location
  this.listRe[type][phase] = regexList.map((r) => new RegExp(`^(${r})$`, 'i'))
}

function loadDomainFile(type, phase) {
  if (!this.cfg.check[phase]) {
    this.logdebug(`skipping ${this.cfg[type][phase]}`)
    return
  }

  const fileName = this.cfg[type][phase]
  const list = this.config.get(fileName, 'list', () => {
    this.loadDomainFile(type, phase)
  })

  // lowercase list items at load (much faster than at run time)
  for (const entry of list) {
    // whitelist entries (!prefix) and email addresses are stored verbatim;
    // bare domains are reduced to the organizational domain
    if (entry.startsWith('!') || entry.includes('@')) {
      this.list[type][phase][entry.toLowerCase()] = true
      continue
    }
    const d = tlds.getOrganizationalDomain(entry)
    if (d) this.list[type][phase][d.toLowerCase()] = true
  }
}

export { any, anyWhitelist, dataAny, getDomain, inList, inReList, initConfig, initLists, loadAccessIni, loadDomainFile, loadFile, loadReFile, mailFromAccess, rcptToAccess, rdnsAccess, rdnsIsListed, rdnsStoreResults, register }

const plugin = { any, anyWhitelist, dataAny, getDomain, inList, inReList, initConfig, initLists, loadAccessIni, loadDomainFile, loadFile, loadReFile, mailFromAccess, rcptToAccess, rdnsAccess, rdnsIsListed, rdnsStoreResults, register }
export default plugin
