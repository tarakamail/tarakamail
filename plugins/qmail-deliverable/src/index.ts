import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'

import url from 'node:url'
// validate an email address is local, using qmail-deliverabled

function register() {
  this.loadQmdIni()
  this.outbound ??= this.server?.outbound

  if (this.cfg.main.checkMailFrom) {
    this.registerHook('mail', 'check_mail_from')
  }
}

function loadQmdIni() {
  this.cfg = this.config.get(
    'qmail-deliverable.ini',
    {
      booleans: ['+main.check_mail_from', '*.check_mail_from'],
    },
    () => {
      this.loadQmdIni()
    },
  )
}

async function checkMailFrom(next, connection, params) {
  if (!this.cfg.main.checkMailFrom) return next()

  // determine if MAIL FROM domain is local

  const email = params[0]?.address
  if (!email) {
    // likely an IP with relaying permission
    results(connection).add(this, { skip: 'mail_from.null', emit: true })
    return next()
  }

  try {
    const qmdR = await this.getQmdResponse(connection, params[0])

    if (!qmdR) {
      results(connection).add(this, { err: 'mail_from.qmd_unavailable' })
      return next()
    }

    // the MAIL FROM sender is verified as a local address
    if (qmdR[0] === OK) {
      results(connection).add(this, { pass: `mail_from.${qmdR[1]}` })
      const domain = params[0]?.host?.toLowerCase()
      if (domain && connection.transaction?.notes) {
        connection.transaction.notes.localSender = domain
      }
      return next()
    }

    if (qmdR[0] === undefined) {
      results(connection).add(this, { err: `mail_from.${qmdR[1]}` })
      return next()
    }

    results(connection).add(this, { msg: `mail_from.${qmdR[1]}` })
    next(CONT, `mail_from.${qmdR[1]}`)
  } catch (err) {
    results(connection).add(this, { err: err.message })
    next(DENYSOFT, err?.message ? err.message : String(err))
  }
}

function doRelaying(plugin, connection, next) {
  if (!connection.transaction) return next()

  // any RCPT is acceptable for txns with relaying privileges
  // this is called in several places where errors or non-local rcpt would
  // otherwise not be allowed
  const txn = connection.transaction
  results(connection).add(plugin, {
    pass: `relaying${txn?.notes?.localSender ? ' local sender' : ''}`,
  })
  if (txn?.notes) txn.notes.set('queue.wants', 'outbound')
  next(OK)
}

async function hookRcpt(next, connection, params) {
  try {
    const rcpt = params[0]
    const qmdRes = await this.getQmdResponse(connection, rcpt)
    this.doQmdResponse(qmdRes, connection, rcpt, next)
  } catch (err) {
    if (connection.relaying) return doRelaying(this, connection, next)
    const results = connection.transaction ? connection.transaction.results : connection.results
    results.add(this, { err: err.message })
    next(DENYSOFT, 'error validating email address')
  }
}

function doQmdResponse(qmdRes, connection, rcpt, next) {
  const txn = connection.transaction
  if (!txn) return next()

  const [rCode, dstType] = qmdRes

  if (rCode === undefined) {
    if (connection.relaying) return doRelaying(this, connection, next)
    results(connection).add(this, { err: `rcpt.${dstType}` })
    return next()
  }

  if (rCode !== OK) {
    if (connection.relaying) return doRelaying(this, connection, next)
    // no need to DENY[SOFT] for invalid addresses. If no rcpt_to.* plugin
    // returns OK, then the address is not accepted.
    results(connection).add(this, { msg: `rcpt.${dstType}` })
    return next(CONT, dstType)
  }

  const domain = rcpt?.host?.toLowerCase()
  const domCfg = this.cfg[domain] || this.cfg.main

  if (domain && txn?.notes) txn.notes.localRecipient = domain
  results(connection).add(this, { pass: `rcpt.${dstType}` })

  let queue = this.getQueue(domain)
  let nextHop = this.getNextHop(domain, queue)

  if (dstType === 'vpopmail dir' && nextHop) {
    if (/^lmtp/.test(nextHop)) queue = 'lmtp'
    nextHop = this.getNextHop(domain, queue)
  }

  if (this.isSplit(txn, queue, nextHop)) {
    if (domCfg?.split === 'defer') {
      if (connection.relaying) return doRelaying(this, connection, next)
      return next(DENYSOFT, 'Split transaction, retry soon')
    }
    results(connection).add(this, { msg: `split queue.wants=outbound`, emit: true })
    txn.notes.set('queue.wants', 'outbound')
    // clear the stale next hop written by notes.set('queue.next_hop', ...)
    delete txn.notes?.queue?.next_hop
  } else {
    if (!txn.notes.get('queue.wants')) {
      results(connection).add(this, {
        msg: `queue.wants=${queue}, next_hop=${nextHop}`,
        emit: true,
      })
      txn.notes.set('queue.wants', queue)
      txn.notes.set('queue.next_hop', nextHop)
    }
  }

  next(OK)
}

function isSplit(txn, queue, nextHop) {
  if (txn.rcptTo.length > 1) {
    const qw = txn.notes.get('queue.wants')
    if (qw && qw !== queue) return true

    const qnh = txn.notes.get('queue.next_hop')
    if (qnh && qnh !== nextHop) return true
  }

  return false // identical destinations
}

function getNextHop(domain, queue) {
  const hop = this.cfg[domain]?.nextHop || this.cfg.main.nextHop
  if (hop) return hop
  return `${queue === 'lmtp' ? 'lmtp' : 'smtp'}://${this.getHost(domain)}`
}

function getQueue(domain) {
  // lmtp, outbound, smtp_forward, qmail-queue
  return this.cfg[domain]?.queue || this.cfg.main.queue
}

function getHost(domain) {
  return this.cfg[domain]?.host || this.cfg.main.host || '127.0.0.1'
}

function getPort(domain) {
  return this.cfg[domain]?.port || this.cfg.main.port || 8998
}

async function getQmdResponse(connection, addr) {
  const domain = addr.host.toLowerCase()
  const email = addr.address

  const fetchUrl = `http://${this.getHost(domain)}:${this.getPort(domain)}/qd1/deliverable?${encodeURIComponent(email)}`

  connection.logdebug(this, `checking ${email}`)
  const fetchImpl = this.fetch || globalThis.fetch
  if (!fetchImpl) throw new Error('fetch is unavailable')

  const timeout = (this.cfg[domain]?.timeout ?? this.cfg.main.timeout ?? 27) * 1000

  let response
  try {
    response = await fetchImpl(fetchUrl, {
      method: 'GET',
      headers: { Connection: 'close' },
      signal: AbortSignal.timeout(timeout),
    })
  } catch (err) {
    connection.logerror(this, `error fetching qmd for ${email}: ${err}`)
    return
  }

  const headers = response.headers?.entries
    ? Object.fromEntries(response.headers.entries())
    : response.headers
  connection.logprotocol(this, `STATUS: ${response.status}`)
  connection.logprotocol(this, `HEADERS: ${JSON.stringify(headers)}`)

  if (!response.ok) {
    connection.logerror(this, `qmd returned HTTP ${response.status} for ${email}`)
    return
  }

  const body = await response.text()
  connection.logprotocol(this, `BODY: ${body}`)

  // ensure body contains a number; fallback to unknown response handling
  const num = Number(String(body || '').trim())
  if (Number.isNaN(num)) {
    connection.logerror(this, `qmd returned invalid body for ${email}: ${body}`)
    return
  }

  return this.decodeQmdResponse(connection, num.toString(16))
}

function decodeQmdResponse(connection, hexnum) {
  connection.logprotocol(this, `HEXRV: ${hexnum}`)

  switch (hexnum) {
    case '11':
      return [DENYSOFT, 'permission failure']
    case '12':
      return [OK, 'qmail-command in dot-qmail']
    case '13':
      return [OK, 'bouncesaying with program']
    case '14': {
      const from = connection.transaction?.mailFrom?.address
      if (!from || from === '<>') {
        return [DENY, 'mailing lists do not accept null senders']
      }
      return [OK, 'ezmlm list']
    }
    case '21':
      return [DENYSOFT, 'Temporarily undeliverable: group/world writable']
    case '22':
      return [DENYSOFT, 'Temporarily undeliverable: sticky home directory']
    case '2f':
      return [DENYSOFT, 'error communicating with qmail-deliverabled.']
    case 'f1':
      return [OK, 'normal delivery']
    case 'f2':
      return [OK, 'vpopmail dir']
    case 'f3':
      return [OK, 'vpopmail alias']
    case 'f4':
      return [OK, 'vpopmail catchall']
    case 'f5':
      return [OK, 'vpopmail vuser']
    case 'f6':
      return [OK, 'vpopmail qmail-ext']
    case 'fe':
      return [DENYSOFT, 'SHOULD NOT HAPPEN']
    case 'ff':
      return [DENY, 'not local']
    case '0':
      return [DENY, 'not deliverable']
    default:
      return [undefined, `unknown rv(${hexnum})`]
  }
}

function hookQueue(next, connection) {
  if (!connection.transaction) return next()
  const qw = connection.transaction.notes.get('queue.wants')
  switch (qw) {
    case 'lmtp':
    case 'outbound':
      if (!this.outbound?.sendTransEmail) {
        this.logerror('outbound is unavailable')
        return next(DENYSOFT, 'outbound is unavailable')
      }

      this.logdebug(`routing to outbound: queue.wants=${qw}`)
      this.outbound.sendTransEmail(connection.transaction, next)
      break
    default:
      next() // do nothing
  }
}

function hookGetMx(next, hmail, domain) {
  if (hmail.todo.notes.get('queue.wants') !== 'lmtp') return next()

  const mx = {
    usingLmtp: true,
    priority: 0,
    port: 24,
    exchange: this.getHost(domain.toLowerCase()),
  }

  const nh = hmail.todo.notes.get('queue.next_hop')
  if (nh) {
    const dest = new url.URL(nh)
    if (dest.hostname) mx.exchange = dest.hostname
    if (dest.port) mx.port = dest.port
    if (dest.username || dest.password) {
      mx.authType = 'plain'
      mx.authUser = decodeURIComponent(dest.username)
      mx.authPass = decodeURIComponent(dest.password)
    }
  }

  this.logdebug(mx)
  next(OK, mx)
}

function results(connection) {
  return connection.transaction ? connection.transaction.results : connection.results
}

export { checkMailFrom, decodeQmdResponse, doQmdResponse, getHost, getNextHop, getPort, getQmdResponse, getQueue, hookGetMx, hookQueue, hookRcpt, isSplit, loadQmdIni, register }

const plugin = { checkMailFrom, decodeQmdResponse, doQmdResponse, getHost, getNextHop, getPort, getQmdResponse, getQueue, hookGetMx, hookQueue, hookRcpt, isSplit, loadQmdIni, register }
export default plugin
