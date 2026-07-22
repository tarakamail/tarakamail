import * as net from "node:net"
const api = {}


const reIpv4 = {
  loopback: /^127\./,
  linkLocal: /^169\.254\./,

  private10: /^10\./, // 10/8
  private192: /^192\.168\./, // 192.168/16
  private172: /^172\.(1[6-9]|2[0-9]|3[01])\./, // 172.16/12

  testnet1: /^192\.0\.2\./, // 192.0.2.0/24
  testnet2: /^198\.51\.100\./, // 198.51.100.0/24
  testnet3: /^203\.0\.113\./, // 203.0.113.0/24
}

const reIpv6 = {
  loopback: /^(0{1,4}:){7}0{0,3}1$/,
  linkLocal: /^fe[89ab][0-9a-f]::/i, // fe80::/10 per RFC 4291
  uniqueLocal: /^f(c|d)[a-f0-9]{2}:/i,
}

api.isPrivateIpv4 = function (ip) {
  // RFC 1918, reserved as "private" IP space
  if (reIpv4.private10.test(ip)) return true
  if (reIpv4.private192.test(ip)) return true
  if (reIpv4.private172.test(ip)) return true

  // RFC 5735
  if (reIpv4.testnet1.test(ip)) return true
  if (reIpv4.testnet2.test(ip)) return true
  if (reIpv4.testnet3.test(ip)) return true

  return false
}

api.isLocalIpv4 = function (ip) {
  if ('0.0.0.0' === ip) return true // RFC 5735

  // 127/8 (loopback)   # RFC 1122
  if (reIpv4.loopback.test(ip)) return true

  // link local: 169.254/16 RFC 3927
  if (reIpv4.linkLocal.test(ip)) return true

  return false
}

api.isLocalIpv6 = function (ip) {
  if (ip === '::') return true // RFC 5735
  if (ip === '::1') return true // RFC 4291

  // 2 more IPv6 notations for ::1
  // 0:0:0:0:0:0:0:1 or 0000:0000:0000:0000:0000:0000:0000:0001
  if (reIpv6.loopback.test(ip)) return true

  // link local: fe80::/10, RFC 4862
  if (reIpv6.linkLocal.test(ip)) return true

  // unique local (fc00::/7)   -> fc00: - fd00:
  if (reIpv6.uniqueLocal.test(ip)) return true

  return false
}

api.isPrivateIp = function (ip) {
  if (net.isIPv4(ip)) return api.isLocalIpv4(ip) || api.isPrivateIpv4(ip)
  if (net.isIPv6(ip)) return api.isLocalIpv6(ip)
  return false
}

export default api
export const isLocalIpv4 = api.isLocalIpv4
export const isLocalIpv6 = api.isLocalIpv6
export const isPrivateIp = api.isPrivateIp
export const isPrivateIpv4 = api.isPrivateIpv4
