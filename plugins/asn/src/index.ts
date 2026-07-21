import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)

import { promises as dns } from 'node:dns'

import fs from 'node:fs/promises'
import net from 'node:net'
import path from 'node:path'
// determine the ASN of the connecting IP



let test_ip = '66.128.51.163'
const providers = []
let conf_providers = ['origin.asn.cymru.com', 'asn.routeviews.org', 'asn.rspamd.com']

// IPv6 DNS zone for each provider (undefined = IPv4 only)
const ipv6_zone_map = {
  'origin.asn.cymru.com': 'origin6.asn.cymru.com',
  'asn.rspamd.com': 'asn6.rspamd.com',
  'asn.routeviews.org': 'origin6.asn.routeviews.org',
}

function expand_ipv6(ip) {
  const parts = ip.split('::')
  let groups
  if (parts.length === 2) {
    const left = parts[0] ? parts[0].split(':') : []
    const right = parts[1] ? parts[1].split(':') : []
    const missing = 8 - left.length - right.length
    const zeros = Array(missing).fill('0000')
    groups = [...left, ...zeros, ...right]
  } else {
    groups = ip.split(':')
  }
  return groups.map((g) => g.padStart(4, '0')).join('')
}

function ipv6_nibbles(ip) {
  return expand_ipv6(ip.toLowerCase()).split('').reverse().join('.')
}


async function register() {
  this.registered = false

  this.load_asn_ini()

  await this.test_and_register_geoip()
  await this.test_and_register_dns_providers()

  if (this.cfg.header.asn) {
    this.register_hook('data_post', 'add_header_asn')
  }
  if (this.cfg.header.provider) {
    this.register_hook('data_post', 'add_header_provider')
  }
}

async function test_and_register_dns_providers() {
  if (!this.cfg.protocols.dns) return // disabled in config

  for (const zone of conf_providers) {
    try {
      const res = await this.get_dns_results(zone, test_ip)
      if (!res) {
        this.logerror(this, `${zone} failed`)
        continue
      }

      this.logdebug(this, `${zone} succeeded`)

      if (!providers.includes(zone)) providers.push(zone)
      if (this.registered) continue
      this.registered = true
      this.register_hook('lookup_rdns', 'lookup_via_dns')
    } catch (err) {
      this.logerror(this, `zone ${zone} encountered ${err.message}`)
    }
  }
  return providers
}

function load_asn_ini() {
  this.cfg = this.config.get(
    'asn.ini',
    {
      booleans: ['+header.asn', '-header.provider', '+protocols.dns', '+protocols.geoip'],
    },
    () => {
      this.load_asn_ini()
      providers.length = 0
      this.test_and_register_dns_providers().catch((err) => {
        this.logerror(this, `provider refresh failed: ${err.message}`)
      })
    },
  )

  const c = this.cfg
  if (c.main.providers !== undefined) {
    if (c.main.providers === '') {
      conf_providers = []
    } else {
      conf_providers = c.main.providers.split(/[\s,;]+/)
    }
  }

  if (c.main.test_ip) test_ip = c.main.test_ip
}

async function get_dns_results(zone, ip) {
  let query
  if (net.isIP(ip) === 4) {
    query = `${ip.split('.').reverse().join('.')}.${zone}`
  } else if (net.isIP(ip) === 6) {
    const v6zone = ipv6_zone_map[zone]
    if (!v6zone) {
      this.logdebug(this, `provider ${zone} does not support IPv6, skipping`)
      return
    }
    query = `${ipv6_nibbles(ip)}.${v6zone}`
  } else {
    this.logdebug(this, `not an IP address: ${ip}`)
    return
  }

  const timeout = (prom, time, exception) => {
    let timer
    return Promise.race([
      prom,
      new Promise((_r, rej) => (timer = setTimeout(rej, time, exception))),
    ]).finally(() => clearTimeout(timer))
  }

  try {
    const addrs = await timeout(
      dns.resolveTxt(query),
      (this.cfg.main.timeout || 4) * 1000,
      new Error(`${zone} timeout`),
    )

    if (!addrs || !addrs[0]) {
      this.logerror(this, `no results for ${query}`)
      return
    }

    const first = addrs[0]

    this.logdebug(this, `${zone} answers: ${first}`)

    return this.get_result(zone, first)
  } catch (err) {
    this.logerror(this, `error: ${err} running: ${query}`)
  }
}

function get_result(zone, first) {
  switch (zone) {
    case 'origin.asn.cymru.com':
      return this.parse_cymru(first.join(''))
    case 'asn.routeviews.org':
      return this.parse_routeviews(first)
    case 'asn.rspamd.com':
      return this.parse_rspamd(first.join(''))
    case 'origin.asn.spameatingmonkey.net':
      return this.parse_monkey(first.join(''))
  }

  this.logerror(this, `unrecognized ASN provider: ${zone}`)
  return
}

function lookup_via_dns(next, connection) {
  if (!this.cfg.protocols.dns) return next()
  if (connection.remote.is_private) return next()

  if (connection.results.get(this)?.asn) return next() // already set, skip

  const promises = []

  for (const zone of providers) {
    promises.push(
      new Promise((resolve) => {
        // connection.loginfo(this, `zone: ${zone}`);

        try {
          this.get_dns_results(zone, connection.remote.ip).then((r) => {
            if (!r) return resolve()

            // store asn & net from any source
            if (r.asn) connection.results.add(this, { asn: r.asn })
            if (r.net) connection.results.add(this, { net: r.net })

            // store provider specific results
            switch (zone) {
              case 'origin.asn.cymru.com':
                connection.results.add(this, { cymru: r })
                break
              case 'asn.routeviews.org':
                connection.results.add(this, { routeviews: r })
                break
              case 'origin.asn.spameatingmonkey.net':
                connection.results.add(this, { monkey: r })
                break
              case 'asn.rspamd.com':
                connection.results.add(this, { rspamd: r })
                break
            }

            resolve()
          })
        } catch (err) {
          connection.results.add(this, { err })
          resolve()
        }
      }),
    )
  }

  Promise.all(promises).then(() => {
    connection.results.add(this, { emit: true })
    next()
  })
}

function parse_routeviews(thing) {
  let labels

  if (typeof thing === 'string' && /,/.test(thing)) {
    labels = thing.split(',')
    return { asn: labels[0], net: `${labels[1]}/${labels[2]}` }
  }

  // this is a correct result (node >= 0.10.26)
  // 99.177.75.208.asn.routeviews.org. IN TXT "40431" "208.75.176.0" "21"
  if (Array.isArray(thing)) {
    labels = thing
  } else {
    // this is what node (< 0.10.26) returns
    // 99.177.75.208.asn.routeviews.org. IN TXT "40431208.75.176.021"
    labels = thing.split(/ /)
  }

  if (labels.length !== 3) {
    this.logerror(this, `result length not 3: ${labels.length} string="${thing}"`)
    return
  }

  // 4294967295 is the RouteViews sentinel for "no ASN data"
  if (labels[0] === '4294967295') return

  return { asn: labels[0], net: `${labels[1]}/${labels[2]}` }
}

function parse_cymru(str) {
  const r = str.split('|').map((s) => s.trim())
  //  99.177.75.208.origin.asn.cymru.com. 14350 IN TXT
  //        "40431 | 208.75.176.0/21 | US | arin | 2007-03-02"
  //        "10290 | 12.129.48.0/24  | US | arin |"
  if (r.length < 4) {
    this.logerror(this, `cymru: bad result length ${r.length} string="${str}"`)
    return
  }
  return { asn: r[0], net: r[1], country: r[2], assignor: r[3], date: r[4] }
}

function parse_monkey(str) {
  const r = str.split('|').map((s) => s.trim())
  // "74.125.44.0/23 | AS15169 | Google Inc. | 2000-03-30"
  // "74.125.0.0/16 | AS15169 | Google Inc. | 2000-03-30 | US"
  if (r.length < 3) {
    this.logerror(this, `monkey: bad result length ${r.length} string="${str}"`)
    return
  }
  return {
    asn: r[1].substring(2),
    net: r[0],
    org: r[2],
    date: r[3],
    country: r[4],
  }
}

function parse_rspamd(str) {
  const r = str.split('|').map((s) => s.trim())
  //  8.8.8.8.asn.rspamd.com. 14350 IN TXT
  //        "15169|8.8.8.0/24|US|arin|"

  if (r.length < 4) {
    this.logerror(this, `rspamd: bad result length ${r.length} string="${str}"`)
    return
  }
  return { asn: r[0], net: r[1], country: r[2], assignor: r[3], date: r[4] }
}

function add_header_asn(next, connection) {
  if (!this.cfg.header.asn) return next()
  const asn = connection.results.get('asn')
  if (!asn?.asn) return next()
  if (!connection.transaction) return next()

  if (asn.net) {
    connection.transaction.add_header('X-Haraka-ASN', `${asn.asn} ${asn.net}`)
  } else {
    connection.transaction.add_header('X-Haraka-ASN', `${asn.asn}`)
  }
  if (asn.org) {
    connection.transaction.add_header('X-Haraka-ASN-Org', `${asn.org}`)
  }

  next()
}

function add_header_provider(next, connection) {
  if (!this.cfg.header.provider) return next()
  const asn = connection.results.get('asn')
  if (!asn?.asn) return next()

  for (const p in asn) {
    if (!asn[p].asn) continue // ignore non-object results

    const name = `X-Haraka-ASN-${p.toUpperCase()}`
    const values = []
    for (const k in asn[p]) {
      values.push(`${k}=${asn[p][k]}`)
    }
    if (values.length === 0) continue
    connection.transaction.add_header(name, values.join(' '))
  }

  next()
}

async function test_and_register_geoip() {
  if (!this.cfg.protocols.geoip) return // disabled in config

  try {
    this.maxmind = require('maxmind')
    if (await this.load_dbs()) {
      this.register_hook('lookup_rdns', 'lookup_via_maxmind')
    }
  } catch (e) {
    this.logerror(e)
    this.logerror("unable to load maxmind, try\n\n\t'npm install -g maxmind'\n\n")
  }
}

async function load_dbs() {
  this.dbsLoaded = 0
  const dbdir = this.cfg.main.dbdir || '/usr/local/share/GeoIP/'
  const dbPath = path.join(dbdir, `GeoLite2-ASN.mmdb`)

  try {
    await fs.access(dbPath)

    this.lookup = await this.maxmind.open(dbPath, {
      // this causes tests to hang, which is why mocha runs with --exit
      watchForUpdates: true,
      cache: {
        max: 1000, // max items in cache
        maxAge: 1000 * 60 * 60, // life time in milliseconds
      },
    })

    this.loginfo(`loaded maxmind db ${dbPath}`)
    this.dbsLoaded++
  } catch (e) {
    console.error(e)
    this.loginfo(`missing [access to] DB ${dbPath}`)
  }

  return this.dbsLoaded
}

function lookup_via_maxmind(next, connection) {
  if (!this.cfg.protocols.geoip) return next()
  if (!this.maxmind || !this.dbsLoaded) return next()

  if (connection.results.get(this)?.asn) return next() // already set, skip

  const asn = this.lookup.get(connection.remote.ip)

  if (asn?.autonomous_system_number) {
    connection.results.add(this, { asn: asn.autonomous_system_number })
  }
  if (asn?.autonomous_system_organization) {
    connection.results.add(this, { org: asn.autonomous_system_organization })
  }
  connection.results.add(this, { emit: true })

  next()
}

export { add_header_asn, add_header_provider, expand_ipv6, get_dns_results, get_result, ipv6_nibbles, load_asn_ini, load_dbs, lookup_via_dns, lookup_via_maxmind, parse_cymru, parse_monkey, parse_routeviews, parse_rspamd, register, test_and_register_dns_providers, test_and_register_geoip }

const plugin = { add_header_asn, add_header_provider, expand_ipv6, get_dns_results, get_result, ipv6_nibbles, load_asn_ini, load_dbs, lookup_via_dns, lookup_via_maxmind, parse_cymru, parse_monkey, parse_routeviews, parse_rspamd, register, test_and_register_dns_providers, test_and_register_geoip }
export default plugin
