import { isPrivateIpv4, isLocalIpv4, isLocalIpv6, isPrivateIp } from "./lib/ip"
import * as net from "node:net"
import * as os from "node:os"
import ipaddr from "ipaddr.js"
import tlds from "@tarakamail/tld"
import lineSocket from "./lib/line_socket"
import endpointMod from "./lib/endpoint"
import configModule from '@tarakamail/config'
import { getDnsResolver } from './lib/dns_config'
import { getMx, getImplicitMx, resolveMxHosts } from './lib/get_mx'
import { getPublicIp } from './lib/get_public_ip'
import HarakaMx from './lib/HarakaMx'
import HostPool from './lib/host_pool'

const api = {}


const dns = getDnsResolver()
// npm modules
const locallyBoundIPs = []

// export config, so config base path can be overloaded by tests
api.config = configModule

api.longToIp = function (n) {
  let d = n % 256
  for (let i = 3; i > 0; i--) {
    n = Math.floor(n / 256)
    d = `${n % 256}.${d}`
  }
  return d
}

api.decToHex = function (d) {
  return d.toString(16)
}

api.hexToDec = function (h) {
  return parseInt(h, 16)
}

api.ipToLong = function (ip) {
  if (!net.isIPv4(ip)) return false

  const d = ip.split('.')
  return ((+d[0] * 256 + +d[1]) * 256 + +d[2]) * 256 + +d[3]
}

api.octetsInString = function (str, oct1, oct2) {
  let oct1Idx
  let oct2Idx

  // test the largest of the two octets first
  if (oct2.length >= oct1.length) {
    oct2Idx = str.lastIndexOf(oct2)
    if (oct2Idx === -1) return false

    oct1Idx = (
      str.substring(0, oct2Idx) + str.substring(oct2Idx + oct2.length)
    ).lastIndexOf(oct1)
    if (oct1Idx === -1) return false

    return true // both were found
  }

  oct1Idx = str.indexOf(oct1)
  if (oct1Idx === -1) return false

  oct2Idx = (
    str.substring(0, oct1Idx) + str.substring(oct1Idx + oct1.length)
  ).lastIndexOf(oct2)
  if (oct2Idx === -1) return false

  return true
}

api.isIpInStr = function (ip, str) {
  if (!str) return false
  if (!ip) return false
  if (!net.isIPv4(ip)) return false // IPv4 only, for now

  const hostPart = tlds.splitHostname(str, 1)[0].toString()
  const octets = ip.split('.')

  // See if the 3rd and 4th octets appear in the string
  if (api.octetsInString(hostPart, octets[2], octets[3])) {
    return true
  }
  // then the 1st and 2nd octets
  if (api.octetsInString(hostPart, octets[0], octets[1])) {
    return true
  }

  // Whole IP in hex
  let hostPartCopy = hostPart
  const ipHex = api.decToHex(api.ipToLong(ip))
  for (let i = 0; i < 4; i++) {
    const part = hostPartCopy.indexOf(ipHex.substring(i * 2, i * 2 + 2))
    if (part === -1) break
    if (i === 3) return true
    hostPartCopy =
      hostPartCopy.substring(0, part) + hostPartCopy.substring(part + 2)
  }
  return false
}

api.isPrivateIpv4 = isPrivateIpv4
api.isLocalIpv4 = isLocalIpv4
api.isLocalIpv6 = isLocalIpv6
api.isPrivateIp = isPrivateIp

api.onLocalInterface = function (ip) {
  if (locallyBoundIPs.length === 0) {
    const ifList = os.networkInterfaces()
    for (const ifName of Object.keys(ifList)) {
      for (const addr of ifList[ifName]) {
        locallyBoundIPs.push(addr.address)
      }
    }
  }

  return locallyBoundIPs.includes(ip)
}

api.isLocalHost = async function (dstHost) {
  // Is the destination hostname/IP delivered to a hostname or IP
  // that's local to _this_ mail server?
  const localIps = []
  const destIps = []

  try {
    const publicIp = await api.getPublicIp()
    if (publicIp) localIps.push(publicIp)

    const localHostname = api.getPrimaryHostName()
    localIps.push(...(await api.getIpsByHost(localHostname)))

    if (net.isIP(dstHost)) {
      destIps.push(dstHost)
    } else {
      if (dstHost === localHostname) return true
      destIps.push(...(await api.getIpsByHost(dstHost)))
    }
  } catch (ignore) {
    // console.error(ignore.message)
    return false
  }

  for (const ip of destIps) {
    if (api.isLocalIp(ip)) return true
    if (localIps.includes(ip)) return true
  }
  return false
}

api.isLocalIp = function (ip) {
  if (api.onLocalInterface(ip)) return true

  if (net.isIPv4(ip)) return isLocalIpv4(ip)
  if (net.isIPv6(ip)) return isLocalIpv6(ip)

  // console.error(`invalid IP address: ${ip}`);
  return false
}

// backwards compatibility for non-public modules. Sunset: v3.0
api.isRfc1918 = api.isPrivateIp

api.isIpLiteral = function (host) {
  return api.getIpanyRe('^\\[(IPv6:)?', '\\]$', '').test(host)
}

api.isIpv4Literal = function (host) {
  return /^\[(\d{1,3}\.){3}\d{1,3}\]$/.test(host)
}

api.sameIpv4Network = function (ip, ipList) {
  if (!ipList || !ipList.length) {
    console.error('same_ipv4_network, no ip list!')
    return false
  }
  if (!net.isIPv4(ip)) {
    console.error('same_ipv4_network, IP is not IPv4!')
    return false
  }

  const first3 = ip.split('.').slice(0, 3).join('.')

  for (const listIp of ipList) {
    if (!net.isIPv4(listIp)) {
      console.error('same_ipv4_network, IP in list is not IPv4!')
      continue
    }
    if (first3 === listIp.split('.').slice(0, 3).join('.')) return true
  }
  return false
}

api.getIpanyRe = function (prefix = '', suffix = '', modifier = 'mg') {
  return new RegExp(
    prefix +
      `(` + // capture group
      `(?:(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\\.(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\\.(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\\.(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?))|(?:(?:(?:(?:(?:(?:(?:[0-9a-fA-F]{1,4})):){6})(?:(?:(?:(?:(?:[0-9a-fA-F]{1,4})):(?:(?:[0-9a-fA-F]{1,4})))|(?:(?:(?:(?:(?:25[0-5]|(?:[1-9]|1[0-9]|2[0-4])?[0-9]))\\.){3}(?:(?:25[0-5]|(?:[1-9]|1[0-9]|2[0-4])?[0-9])))))))|(?:(?:::(?:(?:(?:[0-9a-fA-F]{1,4})):){5})(?:(?:(?:(?:(?:[0-9a-fA-F]{1,4})):(?:(?:[0-9a-fA-F]{1,4})))|(?:(?:(?:(?:(?:25[0-5]|(?:[1-9]|1[0-9]|2[0-4])?[0-9]))\\.){3}(?:(?:25[0-5]|(?:[1-9]|1[0-9]|2[0-4])?[0-9])))))))|(?:(?:(?:(?:(?:[0-9a-fA-F]{1,4})))?::(?:(?:(?:[0-9a-fA-F]{1,4})):){4})(?:(?:(?:(?:(?:[0-9a-fA-F]{1,4})):(?:(?:[0-9a-fA-F]{1,4})))|(?:(?:(?:(?:(?:25[0-5]|(?:[1-9]|1[0-9]|2[0-4])?[0-9]))\\.){3}(?:(?:25[0-5]|(?:[1-9]|1[0-9]|2[0-4])?[0-9])))))))|(?:(?:(?:(?:(?:(?:[0-9a-fA-F]{1,4})):){0,1}(?:(?:[0-9a-fA-F]{1,4})))?::(?:(?:(?:[0-9a-fA-F]{1,4})):){3})(?:(?:(?:(?:(?:[0-9a-fA-F]{1,4})):(?:(?:[0-9a-fA-F]{1,4})))|(?:(?:(?:(?:(?:25[0-5]|(?:[1-9]|1[0-9]|2[0-4])?[0-9]))\\.){3}(?:(?:25[0-5]|(?:[1-9]|1[0-9]|2[0-4])?[0-9])))))))|(?:(?:(?:(?:(?:(?:[0-9a-fA-F]{1,4})):){0,2}(?:(?:[0-9a-fA-F]{1,4})))?::(?:(?:(?:[0-9a-fA-F]{1,4})):){2})(?:(?:(?:(?:(?:[0-9a-fA-F]{1,4})):(?:(?:[0-9a-fA-F]{1,4})))|(?:(?:(?:(?:(?:25[0-5]|(?:[1-9]|1[0-9]|2[0-4])?[0-9]))\\.){3}(?:(?:25[0-5]|(?:[1-9]|1[0-9]|2[0-4])?[0-9])))))))|(?:(?:(?:(?:(?:(?:[0-9a-fA-F]{1,4})):){0,3}(?:(?:[0-9a-fA-F]{1,4})))?::(?:(?:[0-9a-fA-F]{1,4})):)(?:(?:(?:(?:(?:[0-9a-fA-F]{1,4})):(?:(?:[0-9a-fA-F]{1,4})))|(?:(?:(?:(?:(?:25[0-5]|(?:[1-9]|1[0-9]|2[0-4])?[0-9]))\\.){3}(?:(?:25[0-5]|(?:[1-9]|1[0-9]|2[0-4])?[0-9])))))))|(?:(?:(?:(?:(?:(?:[0-9a-fA-F]{1,4})):){0,4}(?:(?:[0-9a-fA-F]{1,4})))?::)(?:(?:(?:(?:(?:[0-9a-fA-F]{1,4})):(?:(?:[0-9a-fA-F]{1,4})))|(?:(?:(?:(?:(?:25[0-5]|(?:[1-9]|1[0-9]|2[0-4])?[0-9]))\\.){3}(?:(?:25[0-5]|(?:[1-9]|1[0-9]|2[0-4])?[0-9])))))))|(?:(?:(?:(?:(?:(?:[0-9a-fA-F]{1,4})):){0,5}(?:(?:[0-9a-fA-F]{1,4})))?::)(?:(?:[0-9a-fA-F]{1,4})))|(?:(?:(?:(?:(?:(?:[0-9a-fA-F]{1,4})):){0,6}(?:(?:[0-9a-fA-F]{1,4})))?::))))` + // complex ipv4 + ipv6
      `)` + // end capture
      `${suffix}`,
    modifier,
  )
}

// Resolve a hostname to its A and AAAA addresses, reporting both the
// addresses found and any per-family lookup errors. Never throws, so callers
// can decide what a partial or empty result means
api.getHostIPs = async function (hostname) {
  const addrs = []
  const errors = []

  // defer into a microtask so a synchronous throw (e.g. a non-string
  // hostname) becomes a rejection captured here rather than escaping
  const settled = await Promise.allSettled([
    Promise.resolve().then(() => dns.resolve6(hostname)),
    Promise.resolve().then(() => dns.resolve4(hostname)),
  ])
  for (const res of settled) {
    if (res.status === 'fulfilled') addrs.push(...res.value)
    else errors.push(res.reason)
  }

  return { addrs, errors }
}

api.getIpsByHost = async function (hostname, done) {
  const { addrs, errors } = await api.getHostIPs(hostname)
  const ips = [...new Set(addrs)]
  if (done) done(errors, ips) // callback form also surfaces the errors
  return ips
}

api.ipv6Reverse = function (ipv6) {
  ipv6 = ipaddr.parse(ipv6)
  return ipv6
    .toNormalizedString()
    .split(':')
    .map((n) => parseInt(n, 16).toString(16).padStart(4, '0'))
    .join('')
    .split('')
    .reverse()
    .join('.')
}

api.ipv6Bogus = function (ipv6) {
  try {
    return ipaddr.parse(ipv6).range() !== 'unicast'
  } catch (e) {
    // If we get an error from parsing, return true for bogus.
    console.error(`ipv6_bogus(${ipv6}): ${e.message}`)
    return true
  }
}

// `item` is a CIDR string like "10.0.0.0/8" or a bare IP. Returns true if
// the network described by `item` contains `ip`. Caller must ensure `ip` is
// a valid IPv4/IPv6 literal — non-IPs short-circuit before this is called.
function cidrContainsIp(item, ip) {
  const [cNet, cMaskStr] = item.split('/')
  if (!net.isIP(cNet)) return false
  // Family mismatch: 1.2.3.4 doesn't live in ::/0, and vice versa.
  if (net.isIPv4(ip) !== net.isIPv4(cNet)) return false
  const cMask = parseInt(cMaskStr, 10) || (net.isIPv6(cNet) ? 128 : 32)
  return ipaddr.parse(ip).match(ipaddr.parse(cNet), cMask)
}

api.ipInList = function (list, ip) {
  if (list === undefined) return false

  const isArray = Array.isArray(list)
  if (isArray && list.includes(ip)) return true
  if (!isArray && Object.hasOwn(list, ip)) return true

  // CIDR matching is only meaningful when the query is an IP.
  const isIp = net.isIP(ip)

  for (const item of isArray ? list : Object.keys(list)) {
    if (isIp && cidrContainsIp(item, ip)) return true
  }
  return false
}

api.normalizeIp = function (ip) {
  if (!net.isIP(ip)) return null
  return ipaddr.process(ip).toString()
}

api.getPrimaryHostName = function () {
  return api.config.get('me') || os.hostname()
}

api.getMx = getMx
api.getImplicitMx = getImplicitMx
api.resolveMxHosts = resolveMxHosts
api.getPublicIp = getPublicIp
api.HarakaMx = HarakaMx

api.LineSocket = lineSocket.LineSocket
api.addLineProcessor = lineSocket.addLineProcessor

api.endpoint = endpointMod.endpoint
api.Endpoint = endpointMod.Endpoint
api.parseSockaddr = endpointMod.parseSockaddr

api.HostPool = HostPool

api.parseProxyLine = function (line) {
  const proxyLine = line?.toString().replace(/\r?\n$/, '')
  const match = /^(?:PROXY )?(TCP4|TCP6|UNKNOWN) (\S+) (\S+) (\d+) (\d+)$/.exec(proxyLine)
  if (!match) return null

  const proto = match[1]
  const srcIp = match[2]
  const dstIp = match[3]
  const srcPort = match[4]
  const dstPort = match[5]

  if (proto === 'TCP4' && ipaddr.IPv4.isValid(srcIp) && ipaddr.IPv4.isValid(dstIp)) {
    return { type: 'haproxy', proto, srcIp, srcPort, dstIp, dstPort }
  }

  if (proto === 'TCP6' && ipaddr.IPv6.isValid(srcIp) && ipaddr.IPv6.isValid(dstIp)) {
    return { type: 'haproxy', proto, srcIp, srcPort, dstIp, dstPort }
  }

  return null
}

api.isHaproxyAllowed = function (ip) {
  const haproxyConfig =
    api.config.get('connection.ini', {
      booleans: ['+haproxy.enabled'],
    })?.haproxy ?? {}
  const haproxyEnabled = haproxyConfig.enabled !== false
  const haproxyHostsIpv4 = []
  const haproxyHostsIpv6 = []

  if (!haproxyEnabled) return false

  const normalizedIp = api.normalizeIp(ip)
  if (!normalizedIp) return false

  for (const host of haproxyConfig.hosts ?? []) {
    if (!host) continue
    if (net.isIPv6(host.split('/')[0])) {
      haproxyHostsIpv6.push([
        ipaddr.IPv6.parse(host.split('/')[0]),
        parseInt(host.split('/')[1] || 64),
      ])
    } else {
      haproxyHostsIpv4.push([
        ipaddr.IPv4.parse(host.split('/')[0]),
        parseInt(host.split('/')[1] || 32),
      ])
    }
  }

  const haList = net.isIPv6(normalizedIp) ? haproxyHostsIpv6 : haproxyHostsIpv4
  return haList.some((element) =>
    ipaddr.parse(normalizedIp).match(element[0], element[1]),
  )
}

export default api
export const Endpoint = api.Endpoint
export { HarakaMx, HostPool }
export const LineSocket = api.LineSocket
export const addLineProcessor = api.addLineProcessor
export const config = api.config
export const decToHex = api.decToHex
export const endpoint = api.endpoint
export const getHostIPs = api.getHostIPs
export { getImplicitMx }
export const getIpanyRe = api.getIpanyRe
export const getIpsByHost = api.getIpsByHost
export { getMx }
export const getPrimaryHostName = api.getPrimaryHostName
export { getPublicIp }
export const hexToDec = api.hexToDec
export const ipInList = api.ipInList
export const ipToLong = api.ipToLong
export const ipv6Bogus = api.ipv6Bogus
export const ipv6Reverse = api.ipv6Reverse
export const isHaproxyAllowed = api.isHaproxyAllowed
export const isIpInStr = api.isIpInStr
export const isIpLiteral = api.isIpLiteral
export const isIpv4Literal = api.isIpv4Literal
export const isLocalHost = api.isLocalHost
export const isLocalIp = api.isLocalIp
export { isLocalIpv4, isLocalIpv6, isPrivateIp, isPrivateIpv4 }
export const isRfc1918 = api.isRfc1918
export const longToIp = api.longToIp
export const normalizeIp = api.normalizeIp
export const octetsInString = api.octetsInString
export const onLocalInterface = api.onLocalInterface
export const parseSockaddr = api.parseSockaddr
export const parseProxyLine = api.parseProxyLine
export { resolveMxHosts }
export const sameIpv4Network = api.sameIpv4Network
