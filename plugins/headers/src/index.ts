import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'

import { parseHeader } from '@tarakamail/core/address'
import tlds from '@tarakamail/core/tld'
import utils from '@tarakamail/core/utils'
// validate message headers and some fields


function domainSuffixMatch(host, domain) {
  if (!host || !domain) return false
  const h = String(host).toLowerCase()
  const d = String(domain).toLowerCase()
  return h === d || h.endsWith(`.${d}`)
}

function register() {
  this.loadHeadersIni()

  if (this.cfg.check.duplicateSingular) this.registerHook('data_post', 'duplicate_singular')
  if (this.cfg.check.missingRequired) this.registerHook('data_post', 'missing_required')
  if (this.cfg.check.invalidReturnPath) this.registerHook('data_post', 'invalid_return_path')
  if (this.cfg.check.invalidDate) this.registerHook('data_post', 'invalid_date')
  if (this.cfg.check.userAgent) this.registerHook('data_post', 'user_agent')
  if (this.cfg.check.directToMx) this.registerHook('data_post', 'direct_to_mx')

  if (this.cfg.check.fromMatch) this.registerHook('data_post', 'from_match')
  if (this.cfg.check.deliveredTo) this.registerHook('data_post', 'delivered_to')
  if (this.cfg.check.mailingList) this.registerHook('data_post', 'mailing_list')
  if (this.cfg.check.fromPhish) this.registerHook('data_post', 'from_phish')
}

function loadHeadersIni() {
  const plugin = this
  plugin.cfg = plugin.config.get(
    'headers.ini',
    {
      booleans: [
        '+check.duplicate_singular',
        '+check.missing_required',
        '+check.invalid_return_path',
        '+check.invalid_date',
        '+check.user_agent',
        '+check.direct_to_mx',
        '+check.from_match',
        '+check.delivered_to',
        '+check.mailing_list',
        '+check.from_phish',

        '-reject.duplicate_singular',
        '-reject.missing_required',
        '-reject.invalid_return_path',
        '-reject.invalid_date',
        '+reject.delivered_to',
        '-reject.from_phish',
      ],
    },
    () => {
      plugin.loadHeadersIni()
    },
  )

  this.phishTargets = []

  if (plugin.cfg.phishDomains !== undefined) {
    this.logerror('deprecated setting, update headers.ini per the README')

    for (const domain in plugin.cfg.phishDomains) {
      const brand = domain.split('.').slice(0, -1).join('.')
      this.phishTargets.push({
        brand,
        domain,
        pattern: new RegExp(utils.regexpEscape(domain), 'i'),
      })
    }
  }

  if (plugin.cfg.phishTargets) {
    for (const [brand, domain] of Object.entries(plugin.cfg.phishTargets)) {
      // Use word boundaries to avoid false positives
      const escapedName = utils.regexpEscape(brand.toLowerCase())
      this.phishTargets.push({
        brand: brand.toLowerCase(),
        pattern: new RegExp(`\\b${escapedName}\\b`, 'i'),
        domain,
      })
    }
  }
}

function duplicateSingular(next, connection) {
  const plugin = this

  // RFC 5322 Section 3.6, Headers that MUST be unique if present
  const singular =
    plugin.cfg.main.singular !== undefined
      ? plugin.cfg.main.singular.split(',')
      : ['Date', 'From', 'Sender', 'Reply-To', 'To', 'Cc', 'Bcc', 'Message-Id', 'In-Reply-To', 'References', 'Subject']

  const failures = []
  for (const name of singular) {
    if (connection.transaction.header.getAll(name).length <= 1) {
      continue
    }

    connection.transaction.results.add(plugin, { fail: `duplicate:${name}` })
    failures.push(name)
  }

  if (failures.length) {
    if (plugin.cfg.reject.duplicateSingular) {
      return next(DENY, `Only one ${failures[0]} header allowed. See RFC 5322, Section 3.6`)
    }
    return next()
  }

  connection.transaction.results.add(plugin, { pass: 'duplicate' })
  next()
}

function missingRequired(next, connection) {
  const plugin = this

  // Enforce RFC 5322 Section 3.6, Headers that MUST be present
  const required = plugin.cfg.main.required !== undefined ? plugin.cfg.main.required.split(',') : ['Date', 'From']

  const failures = []
  for (const h of required) {
    if (connection.transaction.header.getAll(h).length === 0) {
      connection.transaction.results.add(plugin, { fail: `missing:${h}` })
      failures.push(h)
    }
  }

  if (failures.length) {
    if (plugin.cfg.reject.missingRequired) {
      return next(DENY, `Required header '${failures[0]}' missing`)
    }
    return next()
  }

  connection.transaction.results.add(plugin, { pass: 'missing' })
  next()
}

function invalidReturnPath(next, connection) {
  const plugin = this

  // Tests for Return-Path headers that shouldn't be present

  // RFC 5321#section-4.4 Trace Information
  //   A message-originating SMTP system SHOULD NOT send a message that
  //   already contains a Return-path header field.

  // Return-Path, aka Reverse-PATH, Envelope FROM, RFC5321.MailFrom
  const rp = connection.transaction.header.get('Return-Path')
  if (rp) {
    if (connection.relaying) {
      // On messages we originate
      connection.transaction.results.add(plugin, {
        fail: 'Return-Path',
        emit: true,
      })
      if (plugin.cfg.reject.invalidReturnPath) {
        return next(DENY, 'outgoing mail must not have a Return-Path header (RFC 5321)')
      }
      return next()
    }

    // generally, messages from the internet shouldn't have a
    // Return-Path, except for when they can. Read RFC 5321, it's
    // complicated. In most cases, The Right Thing to do here is to
    // strip the Return-Path header.
    connection.transaction.removeHeader('Return-Path')
    // unless it was added by Haraka. Which at present, doesn't.
  }

  connection.transaction.results.add(plugin, { pass: 'Return-Path' })
  next()
}

function invalidDate(next, connection) {
  const plugin = this

  // Assure Date header value is [somewhat] sane
  const msgDateHdrs = connection.transaction.header.getAll('Date')
  if (!msgDateHdrs || msgDateHdrs.length === 0) return next()

  const rawDate = msgDateHdrs[0]
  connection.logdebug(plugin, `message date: ${utils.sanitize(rawDate, { replacement: '?' })}`)
  const msgDate = Date.parse(rawDate)

  if (Number.isNaN(msgDate)) {
    connection.transaction.results.add(plugin, { fail: 'invalid_date(unparseable)' })
    if (plugin.cfg.reject.invalidDate) {
      return next(DENY, 'The Date header could not be parsed')
    }
    return next()
  }

  const dateFutureDays = plugin.cfg.main.dateFutureDays !== undefined ? plugin.cfg.main.dateFutureDays : 2

  if (dateFutureDays > 0) {
    const tooFuture = new Date()
    tooFuture.setHours(tooFuture.getHours() + 24 * dateFutureDays)
    // connection.logdebug(plugin, "too future: " + too_future);
    if (msgDate > tooFuture) {
      connection.transaction.results.add(plugin, {
        fail: 'invalid_date(future)',
      })
      if (plugin.cfg.reject.invalidDate) {
        return next(DENY, 'The Date header is too far in the future')
      }
      return next()
    }
  }

  const datePastDays = plugin.cfg.main.datePastDays !== undefined ? plugin.cfg.main.datePastDays : 15

  if (datePastDays > 0) {
    const tooOld = new Date()
    tooOld.setHours(tooOld.getHours() - 24 * datePastDays)
    // connection.logdebug(plugin, "too old: " + too_old);
    if (msgDate < tooOld) {
      connection.loginfo(plugin, `date is older than: ${tooOld}`)
      connection.transaction.results.add(plugin, { fail: 'invalid_date(past)' })
      if (plugin.cfg.reject.invalidDate) {
        return next(DENY, 'The Date header is too old')
      }
      return next()
    }
  }

  connection.transaction.results.add(plugin, { pass: 'invalid_date' })
  next()
}

function userAgent(next, connection) {
  const plugin = this

  if (!connection.transaction) return next()

  let foundUa = 0

  // User-Agent: Thunderbird, Squirrelmail, Roundcube, Mutt, MacOutlook,
  //             Kmail, IMP
  // X-Mailer: Apple Mail, swaks, Outlook (12-14), Yahoo Webmail,
  //           Cold Fusion, Zimbra, Evolution
  // X-Yahoo-Newman-Property: Yahoo
  // X-MS-Has-Attach: Outlook 15

  // Check for User-Agent
  const headers = ['user-agent', 'x-mailer', 'x-mua', 'x-yahoo-newman-property', 'x-ms-has-attach']
  // for (const h in headers) {}
  for (const name of headers) {
    const header = connection.transaction.header.get(name)
    if (!header) continue // header not present
    foundUa++
    connection.transaction.results.add(plugin, {
      pass: `UA(${header.substring(0, 12)})`,
    })
  }
  if (foundUa) return next()

  connection.transaction.results.add(plugin, { fail: 'UA' })
  next()
}

function directToMx(next, connection) {
  const plugin = this

  if (!connection.transaction) return next()

  // Legit messages normally have at least 2 hops (Received headers)
  //     MUA -> sending MTA -> Receiving MTA (Haraka?)
  if (connection.notes.authUser) {
    // User authenticated, so we're likely the first MTA
    connection.transaction.results.add(plugin, { skip: 'direct-to-mx(auth)' })
    return next()
  }

  // what about connection.relaying?

  const received = connection.transaction.header.getAll('received')
  if (!received) {
    connection.transaction.results.add(plugin, { fail: 'direct-to-mx(none)' })
    return next()
  }

  const c = received.length
  if (c < 2) {
    connection.transaction.results.add(plugin, {
      fail: `direct-to-mx(too few Received(${c}))`,
    })
    return next()
  }

  connection.transaction.results.add(plugin, { pass: `direct-to-mx(${c})` })
  next()
}

function fromMatch(next, connection) {
  const plugin = this

  // see if the header From matches the envelope FROM. There are valid
  // cases to not match (~10% of ham) but a non-match is much more
  // likely to be spam than ham. This test is useful for heuristics.
  if (!connection.transaction) return next()

  const envAddr = connection.transaction.mailFrom
  if (!envAddr) {
    connection.transaction.results.add(plugin, { fail: 'from_match(null)' })
    return next()
  }

  const hdrFrom = connection.transaction.header.getDecoded('From')
  if (!hdrFrom) {
    connection.transaction.results.add(plugin, { fail: 'from_match(missing)' })
    return next()
  }

  let hdrAddr
  try {
    hdrAddr = parseHeader(hdrFrom)[0]
  } catch (e) {
    connection.logwarn(
      plugin,
      `parsing "${utils.sanitize(hdrFrom.trim(), { replacement: '?' })}" with @haraka/email-address returned error: ${e.message}`,
    )
    connection.transaction.results.add(plugin, {
      fail: 'from_match(rfc_violation)',
    })
    return next()
  }

  if (!hdrAddr) {
    connection.loginfo(plugin, `address at fault is: ${utils.sanitize(hdrFrom, { replacement: '?' })}`)
    connection.transaction.results.add(plugin, {
      fail: 'from_match(unparsable)',
    })
    return next()
  }

  if (envAddr.address.toLowerCase() === hdrAddr.address.toLowerCase()) {
    connection.transaction.results.add(plugin, { pass: 'from_match' })
    return next()
  }

  const extra = ['domain']
  const envDom = tlds.getOrganizationalDomain(envAddr.host)
  const msgDom = tlds.getOrganizationalDomain(hdrAddr.host)
  if (envDom && msgDom && envDom.toLowerCase() === msgDom.toLowerCase()) {
    const fcrdns = connection.results.get('fcrdns')
    const fcrdnsHost = fcrdns && (Array.isArray(fcrdns.fcrdns) ? fcrdns.fcrdns[0] : fcrdns.fcrdns)
    if (domainSuffixMatch(fcrdnsHost, msgDom)) {
      extra.push('fcrdns')
    }
    const helo = connection.results.get('helo.checks')
    if (helo && domainSuffixMatch(helo.heloHost, msgDom)) {
      extra.push('helo')
    }

    connection.transaction.results.add(plugin, {
      pass: `from_match(${extra.join(',')})`,
    })
    return next()
  }

  connection.transaction.results.add(plugin, {
    emit: true,
    fail: `from_match(${envDom} / ${msgDom})`,
  })
  next()
}

function deliveredTo(next, connection) {
  const plugin = this

  const txn = connection.transaction
  if (!txn) return next()
  const delTo = txn.header.get('Delivered-To')
  if (!delTo) return next()

  const rcpts = connection.transaction.rcptTo
  for (const rcptElement of rcpts) {
    const rcpt = rcptElement.address
    if (rcpt !== delTo) continue
    connection.transaction.results.add(plugin, {
      emit: true,
      fail: 'delivered_to',
    })
    if (!plugin.cfg.reject.deliveredTo) continue
    return next(DENY, 'Invalid Delivered-To header content')
  }

  next()
}

function mailingList(next, connection) {
  const plugin = this
  if (!connection.transaction) return next()

  const mlms = {
    'Mailing-List': [
      { mlm: 'ezmlm', match: 'ezmlm' },
      { mlm: 'yahoogroups', match: 'yahoogroups' },
      { mlm: 'googlegroups', match: 'googlegroups' },
    ],
    Sender: [{ mlm: 'majordomo', start: 'owner-' }],
    'X-Mailman-Version': [{ mlm: 'mailman' }],
    'X-Majordomo-Version': [{ mlm: 'majordomo' }],
    'X-Google-Loop': [{ mlm: 'googlegroups' }],
  }

  let foundMlm = 0
  const txr = connection.transaction.results

  for (const name of Object.keys(mlms)) {
    const header = connection.transaction.header.get(name)
    if (!header) {
      continue
    } // header not present
    for (const j of mlms[name]) {
      if (j.start) {
        if (header.substring(0, j.start.length) === j.start) {
          txr.add(plugin, { pass: `MLM(${j.mlm})` })
          foundMlm++
          continue
        }
        connection.logdebug(plugin, `mlm start miss: ${name}: ${header}`)
      }
      if (j.match) {
        if (header.match(new RegExp(j.match, 'i'))) {
          txr.add(plugin, { pass: `MLM(${j.mlm})` })
          foundMlm++
          continue
        }
        connection.logdebug(plugin, `mlm match miss: ${name}: ${header}`)
      }
      if (name === 'X-Mailman-Version') {
        txr.add(plugin, { pass: `MLM(${j.mlm})` })
        foundMlm++
        continue
      }
      if (name === 'X-Majordomo-Version') {
        txr.add(plugin, { pass: `MLM(${j.mlm})` })
        foundMlm++
        continue
      }
      if (name === 'X-Google-Loop') {
        txr.add(plugin, { pass: `MLM(${j.mlm})` })
        foundMlm++
        continue
      }
    }
  }
  if (foundMlm) return next()

  connection.transaction.results.add(plugin, { msg: 'not MLM' })
  next()
}

function fromPhish(next, connection) {
  if (!connection.transaction) return next()

  try {
    const hdrFrom = connection.transaction.header.getDecoded('from')

    if (!hdrFrom) {
      connection.transaction.results.add(this, { skip: 'from_phish(missing)' })
      return next()
    }

    // extract the from domain by parsing the From header, grabbing the first address, extracting the
    // portion following the last @, and reducing that to an Org Domain
    const parsedFrom = parseHeader(hdrFrom)
    if (!parsedFrom || !parsedFrom[0]) {
      connection.transaction.results.add(this, { fail: 'from_phish(unparseable)' })
      return next()
    }
    const hdrFromDomain = tlds.getOrganizationalDomain(parsedFrom[0].address.split('@').at(-1))

    for (const pt of this.phishTargets) {
      if (pt.pattern.test(this.normalizeLookalikes(hdrFrom))) {
        if (this.hasAuthMatch(pt.domain, connection)) continue

        if (hdrFromDomain !== pt.domain) {
          connection.transaction.results.add(this, {
            fail: `from_phish(${pt.brand})`,
            msg: `'${pt.brand}' found when domain is '${hdrFromDomain}' instead of '${pt.domain}'`,
          })

          if (this.cfg.reject.fromPhish) {
            return next(DENY, `Phishing message appears to impersonate ${pt.domain}`)
          }
          return next()
        }
      }
    }

    connection.transaction.results.add(this, { pass: 'from_phish' })
    next()
  } catch (err) {
    connection.transaction.results.add(this, { err: `from_phish: ${err}` })
    next()
  }
}

function hasAuthMatch(domain, conn) {
  // check domain RegEx against spf, dkim, and fcrdns for a match
  const re = new RegExp(utils.regexpEscape(domain), 'i')

  const spf = conn.transaction.results.get('spf') // only check mfrom
  if (spf && re.test(spf.pass)) return true

  // try DKIM via results
  const dkim = conn.transaction.results.get('dkim')
  if (dkim && re.test(dkim.pass)) return true

  // fallback DKIM via notes
  const dkimNote = conn.transaction.notes.dkimResults
  if (dkimNote) {
    const passes = dkimNote.filter((r) => r.result === 'pass' && re.test(r.domain))
    if (passes.length) return true
  }

  if (this.hasFcrdnsMatch(domain, conn)) return true

  return false
}

function normalizeLookalikes(text) {
  return text
    .toLowerCase()
    .replace(/0/g, 'o')
    .replace(/1/g, 'i')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/5/g, 's')
    .replace(/7/g, 't')
    .replace(/8/g, 'b')
    .replace(/\)/g, 'g')
    .replace(/\|/g, 'l')
    .replace(/\$/g, 's')
}

function hasFcrdnsMatch(senderOd, connection) {
  const fcrdns = connection.results.get('fcrdns')
  if (!fcrdns) return false
  if (!fcrdns.fcrdns) return false

  let mailHost = fcrdns.fcrdns
  if (Array.isArray(mailHost)) mailHost = fcrdns.fcrdns[0]

  const fcrdnsOd = tlds.getOrganizationalDomain(mailHost)
  if (fcrdnsOd !== senderOd) return false

  return true
}

export { deliveredTo, directToMx, duplicateSingular, fromMatch, fromPhish, hasAuthMatch, hasFcrdnsMatch, invalidDate, invalidReturnPath, loadHeadersIni, mailingList, missingRequired, normalizeLookalikes, register, userAgent }

const plugin = { deliveredTo, directToMx, duplicateSingular, fromMatch, fromPhish, hasAuthMatch, hasFcrdnsMatch, invalidDate, invalidReturnPath, loadHeadersIni, mailingList, missingRequired, normalizeLookalikes, register, userAgent }
export default plugin
