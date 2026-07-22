import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'

import net from 'node:net'
import DSN from '@tarakamail/core/dsn'
import netUtils from '@tarakamail/core/net'

// Check MAIL FROM domain is resolvable to an MX



function register() {
  this.loadIni()
}

function loadIni() {
  this.cfg = this.config.get(
    'mail_from.is_resolvable.ini',
    {
      booleans: ['-main.allow_mx_ip'],
    },
    () => {
      this.loadIni()
    },
  )

  this.reBogusIp = new RegExp(
    this.cfg.main.reBogusIp ||
      '^(?:0\\.0\\.0\\.0|255\\.255\\.255\\.255|127\\.)',
  )

  const modes = { no: 'no', false: 'defer', defer: 'defer' }
  this.rejectNoMx = modes[this.cfg.reject.noMx] || 'deny'

  // Soft cap on how long we'll wait for DNS per call.
  this.dnsTimeoutMs = parseInt(this.cfg.main.timeoutMs, 10) || 5000
}

// Soft timeout: rejects the await after `ms` ms to bound transaction latency
function withTimeout(promise, ms, label) {
  let timer
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`${label} timed out after ${ms}ms`)
      err.code = 'ETIMEOUT'
      reject(err)
    }, ms)
  })
  return Promise.race([promise, timeoutPromise]).finally(() =>
    clearTimeout(timer),
  )
}

async function hookMail(next, connection, params) {
  const mailFrom = params[0]
  const { results } = connection.transaction

  // ignore MAIL FROM without an @
  if (!mailFrom.host) {
    results.add(this, { skip: 'null host' })
    return next()
  }

  const domain = mailFrom.host

  connection.logdebug(this, `resolving MX for domain ${domain}`)

  let exchanges
  try {
    exchanges = await withTimeout(
      netUtils.getMx(domain),
      this.dnsTimeoutMs,
      'MX lookup',
    )
  } catch (err) {
    results.add(this, { err: err.message })
    return next(DENYSOFT, `Temp. resolver error (${err.code})`)
  }

  connection.logdebug(this, `${domain}: MX => ${JSON.stringify(exchanges)}`)

  if (!exchanges || !exchanges.length) {
    results.add(this, { fail: 'has_fwd_dns', emit: true })
    if (this.rejectNoMx === 'no') return next()
    else
      return next(
        this.rejectNoMx === 'deny' ? DENY : DENYSOFT,
        'No MX for your FROM address',
      )
  }

  // Null MX (RFC 7505) — domain explicitly sends no mail
  if (
    exchanges.length === 1 &&
    exchanges[0].priority === 0 &&
    exchanges[0].exchange === ''
  ) {
    results.add(this, { fail: 'null_mx', emit: true })
    if (this.rejectNoMx === 'no') return next()
    return next(
      DENY,
      DSN.secNullMxSender(`Null MX: ${domain} does not send mail`),
    )
  }

  if (this.cfg.main.allowMxIp) {
    for (const mx of exchanges) {
      if (
        (net.isIPv4(mx.exchange) && !this.reBogusIp.test(mx.exchange)) ||
        (net.isIPv6(mx.exchange) && !netUtils.ipv6Bogus(mx.exchange))
      ) {
        results.add(this, { pass: 'implicit_mx', emit: true })
        return next()
      }
    }
  }

  // filter out the implicit MX and resolve the remaining MX hostnames
  const mxHostnames = exchanges.filter(
    (a) => a.exchange && !net.isIP(a.exchange),
  )
  if (mxHostnames.length) {
    try {
      const resolved = await withTimeout(
        netUtils.resolveMxHosts(mxHostnames),
        this.dnsTimeoutMs,
        'MX-host resolution',
      )
      connection.logdebug(this, `resolved MX => ${JSON.stringify(resolved)}`)
      if (resolved.length) {
        for (const mx of resolved) {
          if (
            (net.isIPv4(mx.exchange) && !this.reBogusIp.test(mx.exchange)) ||
            (net.isIPv6(mx.exchange) && !netUtils.ipv6Bogus(mx.exchange))
          ) {
            results.add(this, { pass: 'has_fwd_dns', emit: true })
            return next()
          }
        }
      }
    } catch (err) {
      // resolve_mx_hosts ignores errors so this is unlikely to happen
      results.add(this, { err: err.message })
      return next(DENYSOFT, `Temp. resolver error (${err.code})`)
    }
  }

  results.add(this, { fail: 'has_fwd_dns', emit: true })
  if (this.rejectNoMx === 'no') return next()
  else
    return next(
      this.rejectNoMx === 'deny' ? DENY : DENYSOFT,
      'No valid MX for your FROM address',
    )
}

export { hookMail, loadIni, register }

const plugin = { hookMail, loadIni, register }
export default plugin
