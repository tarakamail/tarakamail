import { createRequire as __createRequire } from 'node:module'
import { fileURLToPath as __fileURLToPath } from 'node:url'
import { dirname as __pathDirname } from 'node:path'
import * as __cjsImport0 from './HarakaMx'
import * as __cjsImport1 from './dns_config'

const __nativeRequire = __createRequire(import.meta.url)
const require = (specifier) => {
  switch (specifier) {
    case './HarakaMx': return __cjsImport0.default ?? __cjsImport0
    case './dns_config': return __cjsImport1.default ?? __cjsImport1
    default: {
      const loaded = __nativeRequire(specifier)
      return loaded?.default ?? loaded
    }
  }
}
require.resolve = __nativeRequire.resolve
require.cache = __nativeRequire.cache
require.main = __nativeRequire.main
require.extensions = __nativeRequire.extensions
const module = { exports: {} }
const exports = module.exports
const __filename = __fileURLToPath(import.meta.url)
const __dirname = __pathDirname(__filename)
'use strict'

const dns = require('./dns_config').getDnsResolver()
const net = require('node:net')
const { domainToASCII } = require('node:url')

const HarakaMx = require('./HarakaMx')

exports.get_mx = async (raw_domain, cb) => {
  const domain = normalizeDomain(raw_domain)

  try {
    let exchanges = await dns.resolveMx(domain)
    if (exchanges?.length) {
      exchanges = exchanges.map((e) => new HarakaMx(e, domain))
      if (cb) return cb(null, exchanges)
      return exchanges
    }
    // no MX record(s), fall through
  } catch (err) {
    if (fatal_mx_err(err)) {
      if (cb) return cb(err, [])
      throw err
    }
    // non-terminal DNS failure, fall through
  }

  const exchanges = await exports.get_implicit_mx(domain)
  if (cb) return cb(null, exchanges)
  return exchanges
}

exports.get_implicit_mx = async (domain) => {
  // console.log(`No MX for ${domain}, trying AAAA & A records`)

  const r = await Promise.allSettled([dns.resolve6(domain), dns.resolve4(domain)])

  return r
    .filter((a) => a.status === 'fulfilled')
    .flatMap((a) => a.value.map((ip) => new HarakaMx(ip, domain)))
}

exports.resolve_mx_hosts = async (mxes) => {
  // for the given list of MX exchanges, resolve the hostnames to IPs
  const promises = []

  for (const mx of mxes) {
    if (!mx.exchange) {
      // console.error(`MX without an exchange. could be a socket`)
      promises.push(mx)
      continue
    }

    if (net.isIP(mx.exchange)) {
      promises.push(mx) // already resolved
      continue
    }

    // resolve AAAA and A since mx.exchange is a hostname
    promises.push(
      dns
        .resolve6(mx.exchange)
        .then((ips) => ips.map((ip) => ({ ...mx, exchange: ip, from_dns: mx.exchange }))),
    )

    promises.push(
      dns
        .resolve4(mx.exchange)
        .then((ips) => ips.map((ip) => ({ ...mx, exchange: ip, from_dns: mx.exchange }))),
    )
  }

  const settled = await Promise.allSettled(promises)

  return settled.filter((s) => s.status === 'fulfilled').flatMap((s) => s.value)
}

// duplicated from utils, to avoid circular dependency
function sanitize(str, { replacement = '' } = {}) {
  // eslint-disable-next-line no-control-regex
  return String(str ?? '').replace(/[\x00-\x1f\x7f]/g, replacement)
}

function normalizeDomain(raw_domain) {
  let domain = raw_domain

  if (/@/.test(domain)) {
    domain = domain.split('@').pop()
  }

  const ascii = domainToASCII(domain)
  if (/^xn--/.test(domain)) {
    // is punycode IDN with ACE, ASCII Compatible Encoding
  } else if (ascii && ascii !== domain) {
    domain = ascii
    console.log(`\tACE encoded '${sanitize(raw_domain)}' to '${domain}'`)
  }

  return domain
}

function fatal_mx_err(err) {
  switch (err.code) {
    case 'ENODATA':
    case 'ENOTFOUND':
      // likely a hostname with no MX record, drop through
      return false
    default:
      return true
  }
}


const __cjsDefault = module.exports
export default __cjsDefault
const __cjsNamed0 = __cjsDefault.get_implicit_mx
export { __cjsNamed0 as get_implicit_mx }
const __cjsNamed1 = __cjsDefault.get_mx
export { __cjsNamed1 as get_mx }
const __cjsNamed2 = __cjsDefault.resolve_mx_hosts
export { __cjsNamed2 as resolve_mx_hosts }
