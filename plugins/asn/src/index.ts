import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)

import { promises as dns } from 'node:dns'

import fs from 'node:fs/promises'
import net from 'node:net'
import path from 'node:path'
// determine the ASN of the connecting IP



let testIp = '66.128.51.163'
const providers = []
let confProviders = ['origin.asn.cymru.com', 'asn.routeviews.org', 'asn.rspamd.com']

// IPv6 DNS zone for each provider (undefined = IPv4 only)
const ipv6ZoneMap = {
  'origin.asn.cymru.com': 'origin6.asn.cymru.com',
  'asn.rspamd.com': 'asn6.rspamd.com',
  'asn.routeviews.org': 'origin6.asn.routeviews.org',
}

function expandIpv6(ip) {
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

function ipv6Nibbles(ip) {
  return expandIpv6(ip.toLowerCase()).split('').reverse().join('.')
}


async function register() {
  this.registered = false

  this.loadAsnIni()

  await this.testAndRegisterGeoip()
  await this.testAndRegisterDnsProviders()

  if (this.cfg.header.asn) {
    this.registerHook('data_post', 'add_header_asn')
  }
  if (this.cfg.header.provider) {
    this.registerHook('data_post', 'add_header_provider')
  }
}

async function testAndRegisterDnsProviders() {
  if (!this.cfg.protocols.dns) return // disabled in config

  for (const zone of confProviders) {
    try {
      const res = await this.getDnsResults(zone, testIp)
      if (!res) {
        this.logerror(this, `${zone} failed`)
        continue
      }

      this.logdebug(this, `${zone} succeeded`)

      if (!providers.includes(zone)) providers.push(zone)
      if (this.registered) continue
      this.registered = true
      this.registerHook('lookup_rdns', 'lookup_via_dns')
    } catch (err) {
      this.logerror(this, `zone ${zone} encountered ${err.message}`)
    }
  }
  return providers
}

function loadAsnIni() {
  this.cfg = this.config.get(
    'asn.ini',
    {
      booleans: ['+header.asn', '-header.provider', '+protocols.dns', '+protocols.geoip'],
    },
    () => {
      this.loadAsnIni()
      providers.length = 0
      this.testAndRegisterDnsProviders().catch((err) => {
        this.logerror(this, `provider refresh failed: ${err.message}`)
      })
    },
  )

  const c = this.cfg
  if (c.main.providers !== undefined) {
    if (c.main.providers === '') {
      confProviders = []
    } else {
      confProviders = c.main.providers.split(/[\s,;]+/)
    }
  }

  if (c.main.testIp) testIp = c.main.testIp
}

async function getDnsResults(zone, ip) {
  let query
  if (net.isIP(ip) === 4) {
    query = `${ip.split('.').reverse().join('.')}.${zone}`
  } else if (net.isIP(ip) === 6) {
    const v6zone = ipv6ZoneMap[zone]
    if (!v6zone) {
      this.logdebug(this, `provider ${zone} does not support IPv6, skipping`)
      return
    }
    query = `${ipv6Nibbles(ip)}.${v6zone}`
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

    return this.getResult(zone, first)
  } catch (err) {
    this.logerror(this, `error: ${err} running: ${query}`)
  }
}

function getResult(zone, first) {
  switch (zone) {
    case 'origin.asn.cymru.com':
      return this.parseCymru(first.join(''))
    case 'asn.routeviews.org':
      return this.parseRouteviews(first)
    case 'asn.rspamd.com':
      return this.parseRspamd(first.join(''))
    case 'origin.asn.spameatingmonkey.net':
      return this.parseMonkey(first.join(''))
  }

  this.logerror(this, `unrecognized ASN provider: ${zone}`)
  return
}

function lookupViaDns(next, connection) {
  if (!this.cfg.protocols.dns) return next()
  if (connection.remote.isPrivate) return next()

  if (connection.results.get(this)?.asn) return next() // already set, skip

  const promises = []

  for (const zone of providers) {
    promises.push(
      new Promise((resolve) => {
        // connection.loginfo(this, `zone: ${zone}`);

        try {
          this.getDnsResults(zone, connection.remote.ip).then((r) => {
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

function parseRouteviews(thing) {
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

function parseCymru(str) {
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

function parseMonkey(str) {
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

function parseRspamd(str) {
  const r = str.split('|').map((s) => s.trim())
  //  8.8.8.8.asn.rspamd.com. 14350 IN TXT
  //        "15169|8.8.8.0/24|US|arin|"

  if (r.length < 4) {
    this.logerror(this, `rspamd: bad result length ${r.length} string="${str}"`)
    return
  }
  return { asn: r[0], net: r[1], country: r[2], assignor: r[3], date: r[4] }
}

function addHeaderAsn(next, connection) {
  if (!this.cfg.header.asn) return next()
  const asn = connection.results.get('asn')
  if (!asn?.asn) return next()
  if (!connection.transaction) return next()

  if (asn.net) {
    connection.transaction.addHeader('X-Haraka-ASN', `${asn.asn} ${asn.net}`)
  } else {
    connection.transaction.addHeader('X-Haraka-ASN', `${asn.asn}`)
  }
  if (asn.org) {
    connection.transaction.addHeader('X-Haraka-ASN-Org', `${asn.org}`)
  }

  next()
}

function addHeaderProvider(next, connection) {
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
    connection.transaction.addHeader(name, values.join(' '))
  }

  next()
}

async function testAndRegisterGeoip() {
  if (!this.cfg.protocols.geoip) return // disabled in config

  try {
    this.maxmind = require('maxmind')
    if (await this.loadDbs()) {
      this.registerHook('lookup_rdns', 'lookup_via_maxmind')
    }
  } catch (e) {
    this.logerror(e)
    this.logerror("unable to load maxmind, try\n\n\t'npm install -g maxmind'\n\n")
  }
}

async function loadDbs() {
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

function lookupViaMaxmind(next, connection) {
  if (!this.cfg.protocols.geoip) return next()
  if (!this.maxmind || !this.dbsLoaded) return next()

  if (connection.results.get(this)?.asn) return next() // already set, skip

  const asn = this.lookup.get(connection.remote.ip)

  if (asn?.autonomousSystemNumber) {
    connection.results.add(this, { asn: asn.autonomousSystemNumber })
  }
  if (asn?.autonomousSystemOrganization) {
    connection.results.add(this, { org: asn.autonomousSystemOrganization })
  }
  connection.results.add(this, { emit: true })

  next()
}

export { addHeaderAsn, addHeaderProvider, expandIpv6, getDnsResults, getResult, ipv6Nibbles, loadAsnIni, loadDbs, lookupViaDns, lookupViaMaxmind, parseCymru, parseMonkey, parseRouteviews, parseRspamd, register, testAndRegisterDnsProviders, testAndRegisterGeoip }

const plugin = { addHeaderAsn, addHeaderProvider, expandIpv6, getDnsResults, getResult, ipv6Nibbles, loadAsnIni, loadDbs, lookupViaDns, lookupViaMaxmind, parseCymru, parseMonkey, parseRouteviews, parseRspamd, register, testAndRegisterDnsProviders, testAndRegisterGeoip }
export default plugin
