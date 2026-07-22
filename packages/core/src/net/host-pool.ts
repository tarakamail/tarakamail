import { parseSockaddr } from "./endpoint"
import * as net from "node:net"

// Round-robin host pool with dead-host probing and backoff. Generic — no
// SMTP assumptions. Logger is injected via opts; absence is fine (silent).

// Fisher-Yates. Inlined to avoid pulling @tarakamail/core/utils as a dependency.
function shuffle(array) {
  let m = array.length
  while (m) {
    const i = Math.floor(Math.random() * m--)
    ;[array[m], array[i]] = [array[i], array[m]]
  }
  return array
}

class HostPool {
  /**
   * @param {string} hostports_str — comma/space-separated list of host:port pairs
   *   (port defaults to 25 if omitted), e.g. "1.1.1.1:22, 3.3.3.3:44"
   * @param {number} [retry_secs=10] — how long to wait before re-probing a dead host
   * @param {{ logger?: {warn?:Function, info?:Function}, shuffle?: boolean }} [opts]
   */
  constructor(hostportsStr, retrySecs, opts = {}) {
    const hosts = (hostportsStr || '')
      .trim()
      .split(/[\s,]+/)
      .map((hostport) => {
        try {
          const parsed = parseSockaddr(hostport, 25)
          // `|| 25` keeps the historical "treat literal :0 as missing" contract.
          return { host: parsed.host ?? '', port: parsed.port || 25 }
        } catch {
          return { host: hostport, port: 25 }
        }
      })
    this.hostportsStr = hostportsStr
    this.hosts = opts.shuffle === false ? hosts : shuffle(hosts)
    this.deadHosts = {} // hostport => true
    this.lastI = 0
    this.retrySecs = retrySecs || 10
    this.logger = opts.logger
  }

  /**
   * Mark a host as failed. After retry_secs we'll re-probe it; if still down
   * we re-arm the timer, otherwise we let it back into the rotation.
   */
  failed(host, port) {
    const key = `${host}:${port}`
    const retryMsecs = this.retrySecs * 1000
    this.deadHosts[key] = true

    const cbIfStillDead = () => {
      this.logger?.warn?.(
        `${host} ${key} is still dead, will retry in ${this.retrySecs} secs`,
      )
      this.deadHosts[key] = true
      setTimeout(() => {
        this.probeDeadHost(host, port, cbIfStillDead, cbIfAlive)
      }, retryMsecs)
    }

    const cbIfAlive = () => {
      this.logger?.info?.(`${host} ${key} is back! adding back into pool`)
      delete this.deadHosts[key]
    }

    setTimeout(() => {
      this.probeDeadHost(host, port, cbIfStillDead, cbIfAlive)
    }, retryMsecs)
  }

  probeDeadHost(host, port, cbIfStillDead, cbIfAlive) {
    this.logger?.info?.(`probing dead host ${host}:${port}`)

    const connectTimeoutMs = 200
    let s
    try {
      s = this.getSocket()
      s.setTimeout(connectTimeoutMs, () => {
        s.destroy()
        cbIfStillDead()
      })
      s.on('error', () => {
        s.destroy()
        cbIfStillDead()
      })
      s.connect(port, host, () => {
        cbIfAlive()
        s.destroy()
      })
    } catch (e) {
      this.logger?.warn?.(`ERROR in probeDeadHost, got error ${e}`)
      throw e
    }
  }

  // Overrideable for unit tests.
  getSocket() {
    return new net.Socket()
  }

  /**
   * Returns the next live host. If every host is marked dead, returns the
   * next one anyway — protects against widespread transient failures making
   * us refuse traffic to a still-functional backend.
   */
  getHost() {
    let host
    let found

    let firstI = this.lastI + 1
    if (firstI >= this.hosts.length) firstI = 0

    for (let i = 0; i < this.hosts.length; ++i) {
      let j = i + firstI
      if (j >= this.hosts.length) j -= this.hosts.length
      host = this.hosts[j]
      const key = `${host.host}:${host.port}`
      if (this.deadHosts[key]) continue
      this.lastI = j
      found = true
      break
    }

    if (found) return host

    this.logger?.warn?.(
      `no working hosts found, retrying a dead one, config is '${this.hostportsStr}'`,
    )
    this.lastI = firstI
    return this.hosts[firstI]
  }
}

const api = HostPool

export default api
