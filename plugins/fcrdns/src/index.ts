import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'

import dns, { promises as dnsPromises } from 'node:dns'
import net from 'node:net'
import netUtils from '@tarakamail/core/net'
import tlds from '@tarakamail/core/tld'

// built in node modules


const { Resolver } = dnsPromises
const resolver = new Resolver()

// NPM modules


function register() {
  this.loadFcrdnsIni()

  this.registerHook('connect_init', 'initialize_fcrdns')
  this.registerHook('lookup_rdns', 'do_dns_lookups')
  this.registerHook('data', 'add_message_headers')
}

function loadFcrdnsIni() {
  const plugin = this
  plugin.cfg = plugin.config.get(
    'fcrdns.ini',
    {
      booleans: [
        '-reject.no_rdns',
        '-reject.no_fcrdns',
        '-reject.invalid_tld',
        '-reject.generic_rdns',
      ],
    },
    function () {
      plugin.loadFcrdnsIni()
    },
  )

  if (isNaN(plugin.cfg.main.timeout)) {
    plugin.cfg.main.timeout = (plugin.timeout || 30) - 1 || 29
  }
}

function initializeFcrdns(next, connection) {
  // always init, so results.get is deterministic
  connection.results.add(this, {
    fcrdns: [], // PTR host names that resolve to this IP
    invalidTlds: [], // rDNS names with invalid TLDs
    otherIps: [], // IPs from names that didn't match
    ptrNames: [], // Array of host names from PTR query
    ptrMultidomain: false, // Multiple host names in different domains
    hasRdns: false, // does IP have PTR records?
    ptrNameHasIps: false, // PTR host has IP address(es)
    ptrNameToIp: {}, // host names and their IP addresses
    genericRdns: false, // is_generic_rdns() classified this PTR generic
  })

  next()
}

async function resolvePtrNames(ptrNames, connection, next) {
  // Fetch A & AAAA records for each PTR host name
  const promises = []
  const forwardNames = []

  for (const ptrDomain of ptrNames) {
    // Make sure TLD is valid
    if (!tlds.getOrganizationalDomain(ptrDomain.toLowerCase())) {
      connection.results.add(this, { fail: `valid_tld(${ptrDomain})` })
      connection.results.push(this, { invalidTlds: ptrDomain })
      if (!this.cfg.reject.invalidTld) continue
      if (this.isWhitelisted(connection)) continue
      if (netUtils.isPrivateIp(connection.remote.ip)) continue
      return next(
        DENY,
        `client [${connection.remote.ip}] rejected; invalid TLD in rDNS (${ptrDomain})`,
      )
    }

    connection.logdebug(this, `PTRdomain: ${ptrDomain}`)

    forwardNames.push(ptrDomain.toLowerCase())
    promises.push(netUtils.getHostIPs(ptrDomain.toLowerCase()))
  }

  const ipsPerHost = await Promise.all(promises)
  const resultsByForwardName = {}
  for (const [i, { addrs }] of ipsPerHost.entries()) {
    const forwardName = forwardNames[i]
    resultsByForwardName[forwardName] = addrs
    if (addrs.length === 0) {
      connection.results.add(this, { fail: `ptr_valid(${forwardName})` })
    }
  }

  connection.results.add(this, { ptrNameToIp: resultsByForwardName })
  return this.checkFcrdns(connection, resultsByForwardName, next)
}

async function doDnsLookups(next, connection) {
  if (connection.remote.isPrivate) {
    connection.results.add(this, { skip: 'private_ip' })
    return next()
  }

  const rip = connection.remote.ip

  const timer = setTimeout(() => {
    connection.results.add(this, { err: 'timeout', emit: true })
    if (!this.cfg.reject.noRdns) return nextOnce()
    if (this.isWhitelisted(connection)) return nextOnce()
    nextOnce(DENYSOFT, `client [${rip}] rDNS lookup timeout`)
  }, this.cfg.main.timeout * 1000)

  let calledNext = false

  function nextOnce(code, msg) {
    if (calledNext) return
    calledNext = true
    clearTimeout(timer)
    next(code, msg)
  }

  try {
    const ptrNames = await resolver.reverse(rip)
    if (calledNext) return // timed out

    connection.logdebug(this, `rdns.reverse(${rip})`)

    connection.results.add(this, { ptrNames })
    connection.results.add(this, { hasRdns: true })

    await this.resolvePtrNames(ptrNames, connection, nextOnce)
  } catch (err) {
    this.handlePtrError(connection, err, nextOnce)
  }
}

function addMessageHeaders(next, connection) {
  const txn = connection.transaction

  txn.removeHeader('X-Haraka-FCrDNS')
  txn.removeHeader('X-Haraka-rDNS-OtherIPs')

  const fcrdns = connection.results.get('fcrdns')
  if (!fcrdns) {
    connection.results.add(this, { err: 'no fcrdns results!?' })
    return next()
  }

  if (fcrdns.fcrdns?.length) {
    txn.addHeader('X-Haraka-FCrDNS', fcrdns.fcrdns.join(' '))
  }
  if (fcrdns.otherIps?.length) {
    txn.addHeader('X-Haraka-rDNS-OtherIPs', fcrdns.otherIps.join(' '))
  }
  next()
}

function handlePtrError(connection, err, next) {
  const rip = connection.remote.ip
  const errorCode = err?.code || 'unknown'

  switch (err.code) {
    case dns.NOTFOUND:
    case dns.NXDOMAIN:
    case dns.NODATA:
      connection.results.add(this, { fail: 'has_rdns', emit: true })
      if (!this.cfg.reject.noRdns) return next()
      if (this.isWhitelisted(connection)) return next()
      return next(DENY, `client [${rip}] rejected; no rDNS`)
  }

  connection.results.add(this, { err: errorCode })

  if (!this.cfg.reject.noRdns) return next()
  if (this.isWhitelisted(connection)) return next()

  next(DENYSOFT, `client [${rip}] rDNS lookup error (${errorCode})`)
}

function checkFcrdns(connection, results, next) {
  let lastDomain
  for (const [fdom, ips] of Object.entries(results)) {
    // mail.example.com
    if (!fdom) continue
    const orgDomain = tlds.getOrganizationalDomain(fdom) // example.com

    // Multiple domains?
    if (lastDomain && lastDomain !== orgDomain) {
      connection.results.add(this, { ptrMultidomain: true })
    } else {
      lastDomain = orgDomain
    }

    // FCrDNS? PTR -> (A | AAAA) 3. PTR comparison
    this.ptrCompare(ips, connection, fdom)

    // only set ptr_name_has_ips when the PTR resolved to >= 1 forward addresses.
    if (ips?.length) {
      connection.results.add(this, { ptrNameHasIps: true })
    }

    const isGeneric = this.isGenericRdns(connection, fdom)
    if (isGeneric) connection.results.add(this, { genericRdns: true })
    if (
      isGeneric &&
      this.cfg.reject.genericRdns &&
      !this.isWhitelisted(connection)
    ) {
      return next(
        DENY,
        `client ${fdom} [${connection.remote.ip}] rejected;` +
          ` generic rDNS, please use your ISPs SMTP relay`,
      )
    }
  }

  this.logSummary(connection)
  this.saveAuthResults(connection)

  const r = connection.results.get('fcrdns')
  if (!r) return next()
  if (r.fcrdns?.length) return next()

  if (this.cfg.reject.noFcrdns) {
    return next(DENY, 'Sorry, no FCrDNS match found')
  }
  next()
}

function ptrCompare(ipList, connection, domain) {
  if (!ipList || !ipList.length) return false

  if (ipList.includes(connection.remote.ip)) {
    connection.results.add(this, { pass: 'fcrdns' })
    connection.results.push(this, { fcrdns: domain })
    return true
  }

  const ipListV4 = ipList.filter(net.isIPv4)
  if (
    ipListV4.length &&
    netUtils.sameIpv4Network(connection.remote.ip, ipListV4)
  ) {
    connection.results.add(this, { pass: 'fcrdns(net)' })
    connection.results.push(this, { fcrdns: domain })
    return true
  }

  for (const ip of ipList) {
    connection.results.push(this, { otherIps: ip })
  }
  return false
}

function saveAuthResults(connection) {
  const r = connection.results.get('fcrdns')
  if (!r) return

  if (r.fcrdns && r.fcrdns.length) {
    connection.authResults('iprev=pass')
    return true
  }
  if (!r.hasRdns) {
    connection.authResults('iprev=permerror')
    return false
  }
  if (r.err?.length) {
    connection.authResults('iprev=temperror')
    return false
  }
  connection.authResults('iprev=fail')
  return false
}

function isGenericRdns(connection, domain) {
  if (!domain) return false

  if (!netUtils.isIpInStr(connection.remote.ip, domain)) {
    connection.results.add(this, { pass: 'is_generic_rdns' })
    return false
  }

  connection.results.add(this, { fail: 'is_generic_rdns' })

  const orgDom = tlds.getOrganizationalDomain(domain)
  if (!orgDom) {
    connection.loginfo(this, `no org domain for: ${domain}`)
    return false
  }

  const hostPart = domain.split('.').slice(0, orgDom.split('.').length + 1)
  if (/(?:static|business)/.test(hostPart)) {
    // Allow some obvious generic but static ranges
    // EHLO/HELO checks will still catch out hosts that use generic rDNS there
    connection.loginfo(this, 'allowing generic static rDNS')
    return false
  }

  return true
}

function hostNamesAsStr(list) {
  if (!list?.length) return ''
  if (list.length > 2) return `${list.slice(0, 2).join(',')}...`
  return list.join(',')
}

function logSummary(connection) {
  if (!connection) return // connection went away
  const r = connection.results.get('fcrdns')
  if (!r) return

  connection.loginfo(
    this,
    `ip=${connection.remote.ip} ` +
      ` rdns="${hostNamesAsStr(r.ptrNames)}" rdns_len=${r.ptrNames.length}` +
      ` fcrdns="${hostNamesAsStr(r.fcrdns)}" fcrdns_len=${r.fcrdns.length}` +
      ` other_ips_len=${r.otherIps.length} invalid_tlds=${r.invalidTlds.length}` +
      ` generic_rdns=${r.genericRdns ? 'true' : 'false'}`,
  )
}

function isWhitelisted(connection) {
  // allow rdns_acccess whitelist to override
  return connection.notes.rdnsAccess === 'white'
}

export { addMessageHeaders, checkFcrdns, doDnsLookups, handlePtrError, initializeFcrdns, isGenericRdns, isWhitelisted, loadFcrdnsIni, logSummary, ptrCompare, register, resolvePtrNames, saveAuthResults }

const plugin = { addMessageHeaders, checkFcrdns, doDnsLookups, handlePtrError, initializeFcrdns, isGenericRdns, isWhitelisted, loadFcrdnsIni, logSummary, ptrCompare, register, resolvePtrNames, saveAuthResults }
export default plugin
