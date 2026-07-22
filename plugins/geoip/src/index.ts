import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'

import netUtils from '@tarakamail/net-utils'



const pluginName = 'geoip'

function ucFirst(string) {
  return string.charAt(0).toUpperCase() + string.slice(1)
}

async function register() {
  this.loadGeoipIni()

  if (pluginName === 'geoip-lite') return this.registerGeolite()

  try {
    this.maxmind = require('maxmind')
  } catch (e) {
    this.logerror(e.message)
    this.logerror(
      `unable to load maxmind, try\n\n\t'npm install -g maxmind'\n\n`,
    )
  }

  await this.loadDbs()

  if (this.dbsLoaded) {
    this.registerHook('connect', 'lookup_maxmind')
    this.registerHook('data_post', 'add_headers')
  }
}

function registerGeolite() {
  try {
    this.geoip = require('geoip-lite')
  } catch {
    this.logerror(
      `unable to load geoip-lite, try\n\n\t'npm install -g geoip-lite'\n\n`,
    )
    return
  }

  if (!this.geoip) {
    // geoip-lite dropped node 0.8 support, it may not have loaded
    this.logerror('unable to load geoip-lite')
    return
  }

  if (this.geoip) {
    this.loginfo('provider geoip-lite')
    this.registerHook('connect', 'lookup_geoip_lite')
    this.registerHook('data_post', 'add_headers')
  }
}

function loadGeoipIni() {
  const plugin = this

  plugin.cfg = plugin.config.get(
    'geoip.ini',
    {
      booleans: ['-main.calc_distance', '+show.city', '+show.region'],
    },
    function () {
      plugin.loadGeoipIni()
    },
  )

  // legacy settings
  const m = plugin.cfg.main
  if (m.showCity) plugin.cfg.show.city = m.showCity
  if (m.showRegion) plugin.cfg.show.region = m.showRegion
}

async function loadDbs() {
  if (!this.maxmind) return

  this.dbsLoaded = 0
  const dbdir = this.cfg.main.dbdir || '/usr/local/share/GeoIP/'

  for (const db of ['city', 'country', 'ASN']) {
    const dbPath = path.join(dbdir, `GeoLite2-${ucFirst(db)}.mmdb`)
    if (!fs.existsSync(dbPath)) {
      this.logdebug(`missing DB ${dbPath}`)
      continue
    }

    this[`${db}Lookup`] = await this.maxmind.open(dbPath, {
      // watchForUpdates causes tests to hang
      watchForUpdates: false,
      cache: {
        max: 1000, // max items in cache
        maxAge: 1000 * 60 * 60, // lifetime in milliseconds
      },
    })
    this.logdebug(`loaded maxmind db ${dbPath}`)
    this.dbsLoaded++
  }

  this.logdebug(`loaded maxmind with ${this.dbsLoaded} DBs`)
}

function getLocales(loc) {
  const show = []
  const aggRes = { emit: true }

  if (loc.continent && loc.continent.code && loc.continent.code !== '--') {
    aggRes.continent = loc.continent.code
    show.push(loc.continent.code)
  }

  if (loc.country && loc.country.isoCode && loc.country.isoCode !== '--') {
    aggRes.country = loc.country.isoCode
    show.push(loc.country.isoCode)
  }

  if (loc.subdivisions && loc.subdivisions[0].isoCode) {
    aggRes.region = loc.subdivisions[0].isoCode
    if (this.cfg.show.region) show.push(loc.subdivisions[0].isoCode)
  }

  if (loc.city && loc.city.names) {
    aggRes.city = loc.city.names.en
    if (this.cfg.show.city) show.push(loc.city.names.en)
  }

  if (loc.location && isFinite(loc.location.latitude)) {
    aggRes.ll = [loc.location.latitude, loc.location.longitude]
    aggRes.geo = { lat: loc.location.latitude, lon: loc.location.longitude }
  }

  return [show, aggRes]
}

function lookup(next, connection) {
  if (pluginName === 'geoip') return this.lookupMaxmind(next, connection)
  return this.lookupGeoipLite(next, connection)
}

async function lookupGeoipLite(next, connection) {
  // geoip results look like this:
  // range: [ 3479299040, 3479299071 ],
  //    country: 'US',
  //    region: 'CA',
  //    city: 'San Francisco',
  //    ll: [37.7484, -122.4156]

  if (!this.geoip) {
    connection.logerror(this, 'geoip-lite not loaded')
    return next()
  }

  const r = this.getGeoipLite(connection.remote.ip)
  if (!r) return next()

  connection.results.add(this, r)

  const show = []
  if (r.country && r.country !== '--') show.push(r.country)
  if (r.region && this.cfg.main.showRegion) show.push(r.region)
  if (r.city && this.cfg.main.showCity) show.push(r.city)

  if (show.length === 0) return next()

  if (!this.cfg.main.calcDistance) {
    connection.results.add(this, { human: show.join(', '), emit: true })
    return next()
  }

  const distance = await this.calculateDistance(connection, r.ll)
  if (distance) show.push(`${distance}km`)
  connection.results.add(this, { human: show.join(', '), emit: true })
  next()
}

async function lookupMaxmind(next, connection) {
  const loc = this.getGeoipMaxmind(connection.remote.ip)
  if (!loc) return next()

  const [show, aggRes] = this.getLocales(loc)
  if (loc.asn != null) aggRes.asn = loc.asn
  if (loc.asnOrg) aggRes.asnOrg = loc.asnOrg
  if (show.length === 0) return next()

  aggRes.human = show.join(', ')

  if (!this.cfg.main.calcDistance || !loc.location) {
    connection.results.add(this, aggRes)
    return next()
  }

  const distance = await this.calculateDistance(connection, aggRes.ll)
  if (distance) {
    aggRes.distance = distance
    show.push(`${distance}km`)
    aggRes.human = show.join(', ')
  }
  connection.results.add(this, aggRes)
  next()
}

function getGeoip(ip) {
  switch (true) {
    case !ip:
    case !net.isIPv4(ip) && !net.isIPv6(ip):
    case netUtils.isPrivateIp(ip):
      return
  }

  let res
  if (pluginName === 'geoip') res = this.getGeoipMaxmind(ip)
  if (pluginName === 'geoip-lite') res = this.getGeoipLite(ip)
  if (!res) return

  // console.log(res);
  const show = []

  if (pluginName === 'geoip-lite') {
    if (res.continentCode) show.push(res.continentCode)
    if (res.countryCode || res.code) show.push(res.countryCode || res.code)
    if (res.region) show.push(res.region)
    if (res.city) show.push(res.city)
  }

  if (pluginName === 'geoip') {
    // maxmind
    if (res.continent && res.continent.code) show.push(res.continent.code)
    if (res.country && res.country.isoCode) show.push(res.country.isoCode)
    if (res.subdivisions && res.subdivisions[0])
      show.push(res.subdivisions[0].isoCode)
    if (res.city && res.city.names) show.push(res.city.names.en)
  }

  res.human = show.join(', ')
  return res
}

function getGeoipLite(ip) {
  if (!this.geoip) return
  if (!net.isIPv4(ip)) return

  const result = this.geoip.lookup(ip)
  if (result && result.ll) {
    result.latitude = result.ll[0]
    result.longitude = result.ll[1]
  }
  return result
}

function getGeoipMaxmind(ip) {
  if (!this.maxmind) return
  if (!this.dbsLoaded) return

  let loc
  if (this.cityLookup) {
    try {
      loc = this.cityLookup.get(ip)
    } catch {}
  }

  if (!loc && this.countryLookup) {
    try {
      loc = this.countryLookup.get(ip)
    } catch {}
  }

  if (this.ASNLookup) {
    try {
      const asn = this.ASNLookup.get(ip)
      if (asn) {
        loc = loc || {}
        if (asn.autonomousSystemNumber != null) {
          loc.asn = asn.autonomousSystemNumber
        }
        if (asn.autonomousSystemOrganization) {
          loc.asnOrg = asn.autonomousSystemOrganization
        }
      }
    } catch {}
  }

  return loc
}

function addHeaders(next, connection) {
  const txn = connection.transaction
  if (!txn) return next()

  txn.removeHeader('X-Haraka-GeoIP')
  txn.removeHeader('X-Haraka-GeoIP-Received')

  const r = connection.results.get(pluginName)
  if (r) {
    if (r.country) txn.addHeader('X-Haraka-GeoIP', r.human)
    if (r.asn) txn.addHeader('X-Haraka-ASN', r.asn)
    if (r.asnOrg) txn.addHeader('X-Haraka-ASN-Org', r.asnOrg)
  }

  const received = []

  const rh = this.receivedHeaders(connection)
  if (rh && rh.length) received.push(rh)

  const oh = this.originatingHeaders(connection)
  if (oh) received.push(oh)

  // Add any received results to a trace header
  if (received.length) {
    txn.addHeader('X-Haraka-GeoIP-Received', received.join(' '))
  }
  next()
}

function getLocalGeo(ip, connection) {
  if (this.localGeoip) return // cached

  if (!this.localIp) this.localIp = ip
  if (!this.localIp) this.localIp = this.cfg.main.publicIp
  if (!this.localIp) {
    connection.logerror(
      this,
      "can't calculate distance, set public_ip in smtp.ini",
    )
    return
  }

  if (!this.localGeoip) {
    this.localGeoip = this.getGeoip(this.localIp)
  }

  if (!this.localGeoip) {
    connection.logerror(this, 'no GeoIP results for local_ip!')
  }
}

async function calculateDistance(connection, rll) {
  let lIp = this.localIp
  if (!lIp) {
    try {
      lIp = await netUtils.getPublicIp()
    } catch (err) {
      connection.results.add(this, { err })
    }
  }

  this.getLocalGeo(lIp, connection)
  if (!this.localIp || !this.localGeoip) return

  const gl = this.localGeoip.location
    ? this.localGeoip.location
    : this.localGeoip
  const gcd = this.haversine(gl.latitude, gl.longitude, rll[0], rll[1])
  if (gcd && isNaN(gcd)) return

  connection.results.add(this, { distance: gcd })

  if (
    this.cfg.main.tooFar &&
    parseFloat(this.cfg.main.tooFar) < parseFloat(gcd)
  ) {
    connection.results.add(this, { tooFar: true })
  }
  return gcd
}

function haversine(lat1, lon1, lat2, lon2) {
  // calculate the great circle distance using the haversine formula
  // found here: http://www.movable-type.co.uk/scripts/latlong.html
  const earthRadius = 6371 // km
  function toRadians(v) {
    return (v * Math.PI) / 180
  }
  const deltaLat = toRadians(lat2 - lat1)
  const deltaLon = toRadians(lon2 - lon1)
  lat1 = toRadians(lat1)
  lat2 = toRadians(lat2)

  const a =
    Math.sin(deltaLat / 2) * Math.sin(deltaLat / 2) +
    Math.sin(deltaLon / 2) *
      Math.sin(deltaLon / 2) *
      Math.cos(lat1) *
      Math.cos(lat2)
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  return (earthRadius * c).toFixed(0)
}

function receivedHeaders(connection) {
  const received = connection.transaction.header.getAll('received')
  if (!received.length) return []

  const results = []
  const ipanyRe = netUtils.getIpanyRe('[\\[\\(](?:IPv6:)?', '[\\]\\)]')

  // Try and parse each received header
  for (const header of received) {
    for (const match of [...header.matchAll(ipanyRe)]) {
      if (netUtils.isPrivateIp(match[1])) continue // exclude private IP

      const gi = this.getGeoip(match[1])
      const country = getCountry(gi)
      let logmsg = `received=${match[1]}`
      if (country) {
        logmsg += ` country=${country}`
        results.push(`${match[1]}:${country}`)
      }
      connection.loginfo(this, logmsg)
    }
  }
  return results
}

function getCountry(gi) {
  if (pluginName === 'geoip-lite') return getCountryLite(gi)
  if (!gi) return ''
  if (!gi.country) return ''
  if (!gi.country.isoCode) return ''
  return gi.country.isoCode
}

function getCountryLite(gi) {
  if (gi.countryCode) return gi.countryCode
  if (gi.code) return gi.code
  return ''
}

function originatingHeaders(connection) {
  const txn = connection.transaction

  // Try and parse any originating IP headers
  const orig =
    txn.header.get('x-originating-ip') ||
    txn.header.get('x-ip') ||
    txn.header.get('x-remote-ip')

  if (!orig) return

  const match = netUtils.getIpanyRe('(?:IPv6:)?').exec(orig)
  if (!match) return

  const foundIp = match[1]
  if (netUtils.isPrivateIp(foundIp)) return

  const gi = this.getGeoip(foundIp)
  if (!gi) return

  connection.loginfo(this, `originating=${foundIp} ${gi.human}`)
  return `${foundIp}:${getCountry(gi)}`
}

export { addHeaders, calculateDistance, getGeoip, getGeoipLite, getGeoipMaxmind, getLocalGeo, getLocales, haversine, loadDbs, loadGeoipIni, lookup, lookupGeoipLite, lookupMaxmind, originatingHeaders, receivedHeaders, register, registerGeolite }

const plugin = { addHeaders, calculateDistance, getGeoip, getGeoipLite, getGeoipMaxmind, getLocalGeo, getLocales, haversine, loadDbs, loadGeoipIni, lookup, lookupGeoipLite, lookupMaxmind, originatingHeaders, receivedHeaders, register, registerGeolite }
export default plugin
