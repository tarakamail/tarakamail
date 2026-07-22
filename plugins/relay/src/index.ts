import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'

import net from 'node:net'

import ipaddr from 'ipaddr.js'
// relay
//
// documentation via: haraka -h relay

function register() {
  this.loadRelayIni() // plugin.cfg = { }

  if (this.cfg.relay.acl) {
    this.loadAcls() // plugin.acl_allow = [..]
    this.registerHook('connect_init', 'acl')
    this.registerHook('connect', 'pass_relaying')
  }

  if (this.cfg.relay.forceRouting || this.cfg.relay.destDomains) {
    this.loadDestDomains() // plugin.dest.domains = { }
  }

  if (this.cfg.relay.forceRouting) {
    this.registerHook('get_mx', 'force_routing')
  }

  if (this.cfg.relay.destDomains) {
    this.registerHook('rcpt', 'dest_domains')
  }

  if (this.cfg.relay.all) {
    this.registerHook('rcpt', 'all')
  }
}

function loadRelayIni() {
  this.cfg = this.config.get(
    'relay.ini',
    {
      booleans: [
        '+relay.acl',
        '+relay.force_routing',
        '-relay.all',
        '-relay.dest_domains',
      ],
    },
    () => {
      this.loadRelayIni()
    },
  )
}

function loadDestDomains() {
  this.dest = this.config.get('relay_dest_domains.ini', 'ini', () => {
    this.loadDestDomains()
  })
}

function loadAcls() {
  const fileName = 'relay_acl_allow'

  // load with a self-referential callback
  this.aclAllow = this.config.get(fileName, 'list', () => {
    this.loadAcls()
  })

  for (let i = this.aclAllow.length - 1; i >= 0; i--) {
    // Strip inline comments (e.g. "8.8.8.8/32 # note" → "8.8.8.8/32")
    const entry = this.aclAllow[i].split('#')[0].trim()
    if (!entry) {
      this.aclAllow.splice(i, 1)
      continue
    }

    const cidr = entry.split('/')
    if (!net.isIP(cidr[0])) {
      this.logerror(this, `invalid entry in ${fileName}: ${cidr[0]}`)
      this.aclAllow.splice(i, 1)
      continue
    }

    if (!cidr[1]) {
      this.logerror(this, `appending missing CIDR suffix in: ${fileName}`)
      this.aclAllow[i] = `${cidr[0]}/32`
    } else {
      this.aclAllow[i] = entry
    }
  }
}

function acl(next, connection) {
  if (!this.cfg.relay.acl) return next()

  connection.logdebug(
    this,
    `checking ${connection.remote.ip} in relay_acl_allow`,
  )

  if (!this.isAclAllowed(connection)) {
    connection.results.add(this, { skip: 'acl(unlisted)' })
    return next()
  }

  connection.results.add(this, { pass: 'acl' })
  connection.relaying = true
  return next(OK)
}

let passRelaying = (next, connection) => {
  if (connection.relaying) return next(OK)
  next()
}

function isAclAllowed(connection) {
  if (!this.aclAllow?.length) return false

  const { ip } = connection.remote

  for (const item of this.aclAllow) {
    connection.logdebug(this, `checking if ${ip} is in ${item}`)
    const cidr = item.split('/')
    const cNet = cidr[0]
    const cMask = parseInt(cidr[1], 10) || (net.isIPv6(cNet) ? 128 : 32)

    if (!net.isIP(cNet)) continue // bad config entry
    if (net.isIPv4(ip) && net.isIPv6(cNet)) continue
    if (net.isIPv6(ip) && net.isIPv4(cNet)) continue

    if (ipaddr.parse(ip).match(ipaddr.parse(cNet), cMask)) {
      connection.logdebug(this, `checking if ${ip} is in ${item}: yes`)
      return true
    }
  }
  return false
}

function destDomains(next, connection, params) {
  if (!this.cfg.relay.destDomains) return next()

  const { relaying, transaction } = connection ?? {}
  if (!transaction) return next()

  // Skip this if the host is already allowed to relay
  if (relaying) {
    transaction.results.add(this, { skip: 'relay_dest_domain(relay)' })
    return next()
  }

  if (!this.dest) {
    transaction.results.add(this, { err: 'relay_dest_domain(no config!)' })
    return next()
  }

  if (!this.dest.domains) {
    transaction.results.add(this, { skip: 'relay_dest_domain(config)' })
    return next()
  }

  const destDomain = params[0].host
  connection.logdebug(this, `dest_domain = ${destDomain}`)

  const dstCfg = this.dest.domains[destDomain]
  if (!dstCfg) {
    transaction.results.add(this, { fail: 'relay_dest_domain' })
    return next(DENY, 'You are not allowed to relay')
  }

  // guard JSON parsing — a malformed entry in relay_dest_domains.ini
  // should fail closed (deny relay) and surface a config error, not throw.
  let parsed
  try {
    parsed = JSON.parse(dstCfg)
  } catch (err) {
    connection.logerror(
      this,
      `relay_dest_domains[${destDomain}] is not valid JSON: ${err.message}`,
    )
    transaction.results.add(this, { err: `relay_dest_domain(invalid_json)` })
    return next(DENYSOFT, 'Relay config error')
  }
  const { action } = parsed
  connection.logdebug(this, `found config for ${destDomain}: ${action}`)

  switch (action) {
    case 'accept':
      // why enable relaying here? Returning next(OK) will allow the
      // address to be considered 'local'. What advantage does relaying
      // bring?
      connection.relaying = true
      transaction.results.add(this, { pass: 'relay_dest_domain' })
      return next(OK)
    case 'continue':
      // why oh why? Only reason I can think of is to enable outbound.
      connection.relaying = true
      transaction.results.add(this, { pass: 'relay_dest_domain' })
      return next(CONT) // same as next()
    case 'deny':
      transaction.results.add(this, { fail: 'relay_dest_domain' })
      return next(DENY, 'You are not allowed to relay')
  }

  transaction.results.add(this, { fail: 'relay_dest_domain' })
  next(DENY, 'Mail for that recipient is not accepted here.')
}

function forceRouting(next, hmail, domain) {
  if (!this.cfg.relay.forceRouting) return next()
  if (!this.dest?.domains) return next()
  let route = this.dest.domains[domain]

  if (!route) {
    route = this.dest.domains.any
    if (!route) {
      this.logdebug(this, `using MX lookup for: ${domain}`)
      return next()
    }
  }

  // guard JSON parse — fall back to MX lookup
  let nexthop
  try {
    ;({ nexthop } = JSON.parse(route))
  } catch (err) {
    this.logerror(
      this,
      `force_routing: invalid JSON for ${domain}: ${err.message}`,
    )
    return next()
  }
  if (!nexthop) {
    this.logdebug(this, `using MX lookup for: ${domain}`)
    return next()
  }

  this.logdebug(this, `using ${nexthop} for: ${domain}`)
  next(OK, nexthop)
}

function all(next, connection, params) {
  if (!this.cfg.relay.all) return next()

  connection.loginfo(this, `confirming recipient ${params[0]}`)
  connection.relaying = true
  next(OK)
}

export { acl, all, destDomains, forceRouting, isAclAllowed, loadAcls, loadDestDomains, loadRelayIni, passRelaying, register }

const plugin = { acl, all, destDomains, forceRouting, isAclAllowed, loadAcls, loadDestDomains, loadRelayIni, passRelaying, register }
export default plugin
