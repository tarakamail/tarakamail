import * as net from "node:net"
import * as os from "node:os"
import * as url from "node:url"
import config from "@tarakamail/config"

class HarakaMx {
  constructor(obj = {}, domain, options = {}) {
    if (obj instanceof HarakaMx) return obj

    switch (typeof obj) {
      case 'string':
        ;/mtp:\/\//.test(obj) ? this.fromUrl(obj) : this.fromString(obj)
        break
      case 'object':
        this.fromObject(obj)
        break
    }

    if (this.priority === undefined) this.priority = 0

    if (domain && this.fromDns === undefined) {
      this.fromDns = domain.toLowerCase()
    }

    if (options.resolveBindHelo !== false) {
      if (this.bindHelo === undefined) {
        this.bindHelo = (options.config ?? config).get('me') || (options.hostname ?? os.hostname())
      }
    }
  }

  fromObject(obj) {
    for (const prop of [
      'exchange',
      'path',
      'priority',
      'port',
      'bind',
      'bindHelo',
      'usingLmtp',
      'authUser',
      'authPass',
      'authType',
      'fromDns',
    ]) {
      if (obj[prop] !== undefined) this[prop] = obj[prop]
    }
  }

  fromString(str) {
    // Bracketed: [host] or [host]:port
    if (str.startsWith('[')) {
      const end = str.indexOf(']')
      if (end > 0) {
        this.exchange = str.slice(1, end).toLowerCase()
        if (str[end + 1] === ':') {
          const port = parseInt(str.slice(end + 2), 10)
          if (port >= 1 && port <= 65535) this.port = port
        }
        return
      }
    }

    // Unbracketed but a valid IPv6 literal: the whole string is the host
    if (net.isIPv6(str)) {
      this.exchange = str.toLowerCase()
      return
    }

    // Hostname or IPv4, optionally followed by :port
    const colon = str.lastIndexOf(':')
    if (colon > 0 && /^\d+$/.test(str.slice(colon + 1))) {
      const port = parseInt(str.slice(colon + 1), 10)
      if (port >= 1 && port <= 65535) {
        this.exchange = str.slice(0, colon).toLowerCase()
        this.port = port
        return
      }
    }

    this.exchange = str.toLowerCase()
  }

  fromUrl(str) {
    const dest = new url.URL(str)

    switch (dest.protocol) {
      case 'smtp:':
        break
      case 'lmtp:':
        this.usingLmtp = true
        break
    }

    if (dest.hostname) this.exchange = dest.hostname.toLowerCase()
    if (dest.port) this.port = parseInt(dest.port)
    if (dest.username) this.authUser = dest.username
    if (dest.password) this.authPass = dest.password
  }

  toUrl() {
    const host = net.isIPv6(this.exchange) ? `[${this.exchange}]` : this.exchange
    if (this.path) {
      return new url.URL(`file://${host || 'localhost'}${this.path}`).href
    }
    const proto = this.usingLmtp ? 'lmtp://' : 'smtp://'
    const auth = this.authUser ? `${this.authUser}:****@` : ''
    const port = this.port ? `:${this.port}` : ''
    return new url.URL(`${proto}${auth}${host}${port}`).href
  }

  toString() {
    const fromDns = this.fromDns ? ` (via DNS)` : ''
    return `MX ${this.priority} ${this.toUrl()}${fromDns}`
  }
}

const api = HarakaMx

export default api
