import { domainToASCII } from "node:url"
import * as net from "node:net"
import HarakaMx from "./haraka-mx"
import { getDnsResolver } from './dns-config'

const api = {}


const dns = getDnsResolver()
api.getMx = async (rawDomain, cb) => {
  const domain = normalizeDomain(rawDomain)

  try {
    let exchanges = await dns.resolveMx(domain)
    if (exchanges?.length) {
      exchanges = exchanges.map((e) => new HarakaMx(e, domain))
      if (cb) return cb(null, exchanges)
      return exchanges
    }
    // no MX record(s), fall through
  } catch (err) {
    if (fatalMxErr(err)) {
      if (cb) return cb(err, [])
      throw err
    }
    // non-terminal DNS failure, fall through
  }

  const exchanges = await api.getImplicitMx(domain)
  if (cb) return cb(null, exchanges)
  return exchanges
}

api.getImplicitMx = async (domain) => {
  // console.log(`No MX for ${domain}, trying AAAA & A records`)

  const r = await Promise.allSettled([dns.resolve6(domain), dns.resolve4(domain)])

  return r
    .filter((a) => a.status === 'fulfilled')
    .flatMap((a) => a.value.map((ip) => new HarakaMx(ip, domain)))
}

api.resolveMxHosts = async (mxes) => {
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
        .then((ips) => ips.map((ip) => ({ ...mx, exchange: ip, fromDns: mx.exchange }))),
    )

    promises.push(
      dns
        .resolve4(mx.exchange)
        .then((ips) => ips.map((ip) => ({ ...mx, exchange: ip, fromDns: mx.exchange }))),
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

function normalizeDomain(rawDomain) {
  let domain = rawDomain

  if (/@/.test(domain)) {
    domain = domain.split('@').pop()
  }

  const ascii = domainToASCII(domain)
  if (/^xn--/.test(domain)) {
    // is punycode IDN with ACE, ASCII Compatible Encoding
  } else if (ascii && ascii !== domain) {
    domain = ascii
    console.log(`\tACE encoded '${sanitize(rawDomain)}' to '${domain}'`)
  }

  return domain
}

function fatalMxErr(err) {
  switch (err.code) {
    case 'ENODATA':
    case 'ENOTFOUND':
      // likely a hostname with no MX record, drop through
      return false
    default:
      return true
  }
}

export default api
export const getImplicitMx = api.getImplicitMx
export const getMx = api.getMx
export const resolveMxHosts = api.resolveMxHosts
