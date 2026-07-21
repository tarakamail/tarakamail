import { createRequire as __createRequire } from 'node:module'
import { fileURLToPath as __fileURLToPath } from 'node:url'
import { dirname as __pathDirname } from 'node:path'
import * as __cjsImport0 from './lib/HarakaMx'
import * as __cjsImport1 from './lib/dns_config'
import * as __cjsImport2 from './lib/endpoint'
import * as __cjsImport3 from './lib/get_mx'
import * as __cjsImport4 from './lib/get_public_ip'
import * as __cjsImport5 from './lib/host_pool'
import * as __cjsImport6 from './lib/ip'
import * as __cjsImport7 from './lib/line_socket'
import * as __cjsImport8 from '@tarakamail/config'
import * as __cjsImport9 from '@tarakamail/tld'

const __nativeRequire = __createRequire(import.meta.url)
const require = (specifier) => {
  switch (specifier) {
    case './lib/HarakaMx': return __cjsImport0.default ?? __cjsImport0
    case './lib/dns_config': return __cjsImport1.default ?? __cjsImport1
    case './lib/endpoint': return __cjsImport2.default ?? __cjsImport2
    case './lib/get_mx': return __cjsImport3.default ?? __cjsImport3
    case './lib/get_public_ip': return __cjsImport4.default ?? __cjsImport4
    case './lib/host_pool': return __cjsImport5.default ?? __cjsImport5
    case './lib/ip': return __cjsImport6.default ?? __cjsImport6
    case './lib/line_socket': return __cjsImport7.default ?? __cjsImport7
    case '@tarakamail/config': return __cjsImport8.default ?? __cjsImport8
    case '@tarakamail/tld': return __cjsImport9.default ?? __cjsImport9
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

const dns = require('./lib/dns_config').getDnsResolver()
const net = require('node:net')
const os = require('node:os')

// npm modules
const ipaddr = require('ipaddr.js')
const tlds = require('@tarakamail/tld')

const locallyBoundIPs = []

// export config, so config base path can be overloaded by tests
exports.config = require('@tarakamail/config')

exports.long_to_ip = function (n) {
  let d = n % 256
  for (let i = 3; i > 0; i--) {
    n = Math.floor(n / 256)
    d = `${n % 256}.${d}`
  }
  return d
}

exports.dec_to_hex = function (d) {
  return d.toString(16)
}

exports.hex_to_dec = function (h) {
  return parseInt(h, 16)
}

exports.ip_to_long = function (ip) {
  if (!net.isIPv4(ip)) return false

  const d = ip.split('.')
  return ((+d[0] * 256 + +d[1]) * 256 + +d[2]) * 256 + +d[3]
}

exports.octets_in_string = function (str, oct1, oct2) {
  let oct1_idx
  let oct2_idx

  // test the largest of the two octets first
  if (oct2.length >= oct1.length) {
    oct2_idx = str.lastIndexOf(oct2)
    if (oct2_idx === -1) return false

    oct1_idx = (
      str.substring(0, oct2_idx) + str.substring(oct2_idx + oct2.length)
    ).lastIndexOf(oct1)
    if (oct1_idx === -1) return false

    return true // both were found
  }

  oct1_idx = str.indexOf(oct1)
  if (oct1_idx === -1) return false

  oct2_idx = (
    str.substring(0, oct1_idx) + str.substring(oct1_idx + oct1.length)
  ).lastIndexOf(oct2)
  if (oct2_idx === -1) return false

  return true
}

exports.is_ip_in_str = function (ip, str) {
  if (!str) return false
  if (!ip) return false
  if (!net.isIPv4(ip)) return false // IPv4 only, for now

  const host_part = tlds.split_hostname(str, 1)[0].toString()
  const octets = ip.split('.')

  // See if the 3rd and 4th octets appear in the string
  if (exports.octets_in_string(host_part, octets[2], octets[3])) {
    return true
  }
  // then the 1st and 2nd octets
  if (exports.octets_in_string(host_part, octets[0], octets[1])) {
    return true
  }

  // Whole IP in hex
  let host_part_copy = host_part
  const ip_hex = exports.dec_to_hex(exports.ip_to_long(ip))
  for (let i = 0; i < 4; i++) {
    const part = host_part_copy.indexOf(ip_hex.substring(i * 2, i * 2 + 2))
    if (part === -1) break
    if (i === 3) return true
    host_part_copy =
      host_part_copy.substring(0, part) + host_part_copy.substring(part + 2)
  }
  return false
}

const {
  is_private_ipv4,
  is_local_ipv4,
  is_local_ipv6,
  is_private_ip,
} = require('./lib/ip')

exports.is_private_ipv4 = is_private_ipv4
exports.is_local_ipv4 = is_local_ipv4
exports.is_local_ipv6 = is_local_ipv6
exports.is_private_ip = is_private_ip

exports.on_local_interface = function (ip) {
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

exports.is_local_host = async function (dst_host) {
  // Is the destination hostname/IP delivered to a hostname or IP
  // that's local to _this_ mail server?
  const local_ips = []
  const dest_ips = []

  try {
    const public_ip = await exports.get_public_ip()
    if (public_ip) local_ips.push(public_ip)

    const local_hostname = exports.get_primary_host_name()
    local_ips.push(...(await exports.get_ips_by_host(local_hostname)))

    if (net.isIP(dst_host)) {
      dest_ips.push(dst_host)
    } else {
      if (dst_host === local_hostname) return true
      dest_ips.push(...(await exports.get_ips_by_host(dst_host)))
    }
  } catch (ignore) {
    // console.error(ignore.message)
    return false
  }

  for (const ip of dest_ips) {
    if (exports.is_local_ip(ip)) return true
    if (local_ips.includes(ip)) return true
  }
  return false
}

exports.is_local_ip = function (ip) {
  if (exports.on_local_interface(ip)) return true

  if (net.isIPv4(ip)) return is_local_ipv4(ip)
  if (net.isIPv6(ip)) return is_local_ipv6(ip)

  // console.error(`invalid IP address: ${ip}`);
  return false
}

// backwards compatibility for non-public modules. Sunset: v3.0
exports.is_rfc1918 = exports.is_private_ip

exports.is_ip_literal = function (host) {
  return exports.get_ipany_re('^\\[(IPv6:)?', '\\]$', '').test(host)
}

exports.is_ipv4_literal = function (host) {
  return /^\[(\d{1,3}\.){3}\d{1,3}\]$/.test(host)
}

exports.same_ipv4_network = function (ip, ipList) {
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

exports.get_ipany_re = function (prefix = '', suffix = '', modifier = 'mg') {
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
exports.getHostIPs = async function (hostname) {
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

exports.get_ips_by_host = async function (hostname, done) {
  const { addrs, errors } = await exports.getHostIPs(hostname)
  const ips = [...new Set(addrs)]
  if (done) done(errors, ips) // callback form also surfaces the errors
  return ips
}

exports.ipv6_reverse = function (ipv6) {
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

exports.ipv6_bogus = function (ipv6) {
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
function cidr_contains_ip(item, ip) {
  const [c_net, c_mask_str] = item.split('/')
  if (!net.isIP(c_net)) return false
  // Family mismatch: 1.2.3.4 doesn't live in ::/0, and vice versa.
  if (net.isIPv4(ip) !== net.isIPv4(c_net)) return false
  const c_mask = parseInt(c_mask_str, 10) || (net.isIPv6(c_net) ? 128 : 32)
  return ipaddr.parse(ip).match(ipaddr.parse(c_net), c_mask)
}

exports.ip_in_list = function (list, ip) {
  if (list === undefined) return false

  const isArray = Array.isArray(list)
  if (isArray && list.includes(ip)) return true
  if (!isArray && Object.hasOwn(list, ip)) return true

  // CIDR matching is only meaningful when the query is an IP.
  const isIp = net.isIP(ip)

  for (const item of isArray ? list : Object.keys(list)) {
    if (isIp && cidr_contains_ip(item, ip)) return true
  }
  return false
}

exports.normalize_ip = function (ip) {
  if (!net.isIP(ip)) return null
  return ipaddr.process(ip).toString()
}

exports.get_primary_host_name = function () {
  return exports.config.get('me') || os.hostname()
}

for (const l of ['get_mx', 'get_implicit_mx', 'resolve_mx_hosts']) {
  exports[l] = require('./lib/get_mx')[l]
}

exports.get_public_ip = require('./lib/get_public_ip').get_public_ip

exports.HarakaMx = require('./lib/HarakaMx')

const line_socket = require('./lib/line_socket')
exports.LineSocket = line_socket.LineSocket
exports.add_line_processor = line_socket.add_line_processor

const endpoint_mod = require('./lib/endpoint')
exports.endpoint = endpoint_mod.endpoint
exports.Endpoint = endpoint_mod.Endpoint
exports.parseSockaddr = endpoint_mod.parseSockaddr

exports.HostPool = require('./lib/host_pool')

exports.parse_proxy_line = function (line) {
  const proxyLine = line?.toString().replace(/\r?\n$/, '')
  const match = /^(?:PROXY )?(TCP4|TCP6|UNKNOWN) (\S+) (\S+) (\d+) (\d+)$/.exec(proxyLine)
  if (!match) return null

  const proto = match[1]
  const src_ip = match[2]
  const dst_ip = match[3]
  const src_port = match[4]
  const dst_port = match[5]

  if (proto === 'TCP4' && ipaddr.IPv4.isValid(src_ip) && ipaddr.IPv4.isValid(dst_ip)) {
    return { type: 'haproxy', proto, src_ip, src_port, dst_ip, dst_port }
  }

  if (proto === 'TCP6' && ipaddr.IPv6.isValid(src_ip) && ipaddr.IPv6.isValid(dst_ip)) {
    return { type: 'haproxy', proto, src_ip, src_port, dst_ip, dst_port }
  }

  return null
}

exports.is_haproxy_allowed = function (ip) {
  const haproxyConfig =
    exports.config.get('connection.ini', {
      booleans: ['+haproxy.enabled'],
    })?.haproxy ?? {}
  const haproxyEnabled = haproxyConfig.enabled !== false
  const haproxy_hosts_ipv4 = []
  const haproxy_hosts_ipv6 = []

  if (!haproxyEnabled) return false

  const normalized_ip = exports.normalize_ip(ip)
  if (!normalized_ip) return false

  for (const host of haproxyConfig.hosts ?? []) {
    if (!host) continue
    if (net.isIPv6(host.split('/')[0])) {
      haproxy_hosts_ipv6.push([
        ipaddr.IPv6.parse(host.split('/')[0]),
        parseInt(host.split('/')[1] || 64),
      ])
    } else {
      haproxy_hosts_ipv4.push([
        ipaddr.IPv4.parse(host.split('/')[0]),
        parseInt(host.split('/')[1] || 32),
      ])
    }
  }

  const ha_list = net.isIPv6(normalized_ip) ? haproxy_hosts_ipv6 : haproxy_hosts_ipv4
  return ha_list.some((element) =>
    ipaddr.parse(normalized_ip).match(element[0], element[1]),
  )
}


const __cjsDefault = module.exports
export default __cjsDefault
const __cjsNamed0 = __cjsDefault.Endpoint
export { __cjsNamed0 as Endpoint }
const __cjsNamed1 = __cjsDefault.HarakaMx
export { __cjsNamed1 as HarakaMx }
const __cjsNamed2 = __cjsDefault.HostPool
export { __cjsNamed2 as HostPool }
const __cjsNamed3 = __cjsDefault.LineSocket
export { __cjsNamed3 as LineSocket }
const __cjsNamed4 = __cjsDefault.add_line_processor
export { __cjsNamed4 as add_line_processor }
const __cjsNamed5 = __cjsDefault.config
export { __cjsNamed5 as config }
const __cjsNamed6 = __cjsDefault.dec_to_hex
export { __cjsNamed6 as dec_to_hex }
const __cjsNamed7 = __cjsDefault.endpoint
export { __cjsNamed7 as endpoint }
const __cjsNamed8 = __cjsDefault.getHostIPs
export { __cjsNamed8 as getHostIPs }
const __cjsNamed9 = __cjsDefault.get_implicit_mx
export { __cjsNamed9 as get_implicit_mx }
const __cjsNamed10 = __cjsDefault.get_ipany_re
export { __cjsNamed10 as get_ipany_re }
const __cjsNamed11 = __cjsDefault.get_ips_by_host
export { __cjsNamed11 as get_ips_by_host }
const __cjsNamed12 = __cjsDefault.get_mx
export { __cjsNamed12 as get_mx }
const __cjsNamed13 = __cjsDefault.get_primary_host_name
export { __cjsNamed13 as get_primary_host_name }
const __cjsNamed14 = __cjsDefault.get_public_ip
export { __cjsNamed14 as get_public_ip }
const __cjsNamed15 = __cjsDefault.hex_to_dec
export { __cjsNamed15 as hex_to_dec }
const __cjsNamed16 = __cjsDefault.ip_in_list
export { __cjsNamed16 as ip_in_list }
const __cjsNamed17 = __cjsDefault.ip_to_long
export { __cjsNamed17 as ip_to_long }
const __cjsNamed18 = __cjsDefault.ipv6_bogus
export { __cjsNamed18 as ipv6_bogus }
const __cjsNamed19 = __cjsDefault.ipv6_reverse
export { __cjsNamed19 as ipv6_reverse }
const __cjsNamed20 = __cjsDefault.is_haproxy_allowed
export { __cjsNamed20 as is_haproxy_allowed }
const __cjsNamed21 = __cjsDefault.is_ip_in_str
export { __cjsNamed21 as is_ip_in_str }
const __cjsNamed22 = __cjsDefault.is_ip_literal
export { __cjsNamed22 as is_ip_literal }
const __cjsNamed23 = __cjsDefault.is_ipv4_literal
export { __cjsNamed23 as is_ipv4_literal }
const __cjsNamed24 = __cjsDefault.is_local_host
export { __cjsNamed24 as is_local_host }
const __cjsNamed25 = __cjsDefault.is_local_ip
export { __cjsNamed25 as is_local_ip }
const __cjsNamed26 = __cjsDefault.is_local_ipv4
export { __cjsNamed26 as is_local_ipv4 }
const __cjsNamed27 = __cjsDefault.is_local_ipv6
export { __cjsNamed27 as is_local_ipv6 }
const __cjsNamed28 = __cjsDefault.is_private_ip
export { __cjsNamed28 as is_private_ip }
const __cjsNamed29 = __cjsDefault.is_private_ipv4
export { __cjsNamed29 as is_private_ipv4 }
const __cjsNamed30 = __cjsDefault.is_rfc1918
export { __cjsNamed30 as is_rfc1918 }
const __cjsNamed31 = __cjsDefault.long_to_ip
export { __cjsNamed31 as long_to_ip }
const __cjsNamed32 = __cjsDefault.normalize_ip
export { __cjsNamed32 as normalize_ip }
const __cjsNamed33 = __cjsDefault.octets_in_string
export { __cjsNamed33 as octets_in_string }
const __cjsNamed34 = __cjsDefault.on_local_interface
export { __cjsNamed34 as on_local_interface }
const __cjsNamed35 = __cjsDefault.parseSockaddr
export { __cjsNamed35 as parseSockaddr }
const __cjsNamed36 = __cjsDefault.parse_proxy_line
export { __cjsNamed36 as parse_proxy_line }
const __cjsNamed37 = __cjsDefault.resolve_mx_hosts
export { __cjsNamed37 as resolve_mx_hosts }
const __cjsNamed38 = __cjsDefault.same_ipv4_network
export { __cjsNamed38 as same_ipv4_network }
