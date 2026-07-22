import tlds from '@tarakamail/core/tld'

function register() {
  this.inherits('@tarakamail/plugin-redis')

  this.loadSenderIni()

  this.registerHook('init_master', 'init_redis_plugin')
  this.registerHook('init_child', 'init_redis_plugin')

  this.registerHook('mail', 'is_authenticated')
  this.registerHook('rcpt_ok', 'check_recipient')
  this.registerHook('queue_ok', 'update_sender')
  this.registerHook('data_post', 'is_dkim_authenticated')
}

function loadSenderIni() {
  const plugin = this

  plugin.cfg = plugin.config.get('known-senders.ini', function () {
    plugin.loadSenderIni()
  })

  if (plugin.cfg.ignoredOds === undefined) plugin.cfg.ignoredOds = {}

  plugin.mergeRedisIni()
}

/*
 *                 Outbound Processing
 *
 * Identify and save to Redis domains the local users send email to
 *
 * Context: these functions run after a message has been queued.
 *
 */

async function updateSender(next, connection, params) {
  const plugin = this
  // queue_ok arguments: next, connection, msg
  // ok 1390590369 qp 634 (F82E2DD5-9238-41DC-BC95-9C3A02716AD2.1)

  let senderOd
  let rcptDomains

  function errNext(err) {
    connection.logerror(plugin, `update_sender: ${err}`)
    next(null, null, senderOd, rcptDomains)
  }

  // connection.loginfo(this, params);
  if (!connection) return errNext('no connection')
  if (!connection.transaction) return errNext('no transaction')
  if (!connection.relaying) return next()
  const txn = connection.transaction

  senderOd = this.getSenderDomainByTxn(txn)
  if (!senderOd) return errNext('no sender domain')
  if (senderOd in plugin.cfg.ignoredOds)
    return errNext(`ignored(${senderOd})`)

  rcptDomains = this.getRecipientDomainsByTxn(txn)
  if (rcptDomains.length === 0) {
    return errNext(`no rcpt ODs for ${senderOd}`)
  }

  // within this function, the sender is a local domain
  // and the recipient is an external domain
  try {
    const multi = this.db.multi()
    for (const rcptDomain of rcptDomains) {
      multi.hIncrBy(senderOd, rcptDomain, 1)
    }

    const replies = await multi.exec()
    for (let i = 0; i < rcptDomains.length; i++) {
      connection.loginfo(
        this,
        `saved ${senderOd} : ${rcptDomains[i]} : ${replies[i]}`,
      )
    }
    next(null, null, senderOd, rcptDomains)
  } catch (err) {
    connection.logerror(this, err)
    next()
  }
}

function getSenderDomainByTxn(txn) {
  if (!txn.mailFrom || !txn.mailFrom.host) return
  const senderOd = tlds.getOrganizationalDomain(txn.mailFrom.host)
  if (txn.mailFrom.host !== senderOd) {
    this.logdebug(`sender: ${txn.mailFrom.host} -> ${senderOd}`)
  }
  return senderOd
}

function getRecipientDomainsByTxn(txn) {
  const plugin = this

  const rcptDomains = []
  if (!txn.rcptTo) return rcptDomains

  for (const element of txn.rcptTo) {
    if (!element.host) continue
    const rcptOd = tlds.getOrganizationalDomain(element.host)
    if (!rcptOd) continue
    if (element.host !== rcptOd) {
      plugin.loginfo(`rcpt: ${element.host} -> ${rcptOd}`)
    }
    if (rcptDomains.indexOf(rcptOd) === -1) {
      // not a duplicate, add to the list
      rcptDomains.push(rcptOd)
    }
  }
  return rcptDomains
}

/*
 *                Inbound Processing
 *
 * Look for sender domains we can validate against something. Anything..
 *   FCrDNS, SPF, DKIM, verified TLS host name, etc..
 *
 * When verified / validated sender domains are found, check to see if
 * their recipients have ever sent mail to their domain.
 */

// early checks, on the mail hook
function isAuthenticated(next, connection, params) {
  // only validate inbound messages
  if (connection.relaying) return next()

  const senderOd = this.getSenderDomainByTxn(connection.transaction)
  if (!senderOd) return next()
  if (senderOd in this.cfg.ignoredOds) return next()

  if (this.hasFcrdnsMatch(senderOd, connection)) {
    connection.logdebug(this, `+fcrdns: ${senderOd}`)
    return next(null, null, senderOd)
  }
  if (this.hasSpfMatch(senderOd, connection)) {
    connection.logdebug(this, `+spf: ${senderOd}`)
    return next(null, null, senderOd)
  }

  // Maybe: TLS verified domain?
  if (connection.tls.verified) {
    // TODO: get the CN and Subject Alternative Names of the cert
    // then look for match with sender_od
    connection.logdebug(this, `+tls: ${senderOd}`)
    // return next(null, null, sender_od);
  }

  next()
}

function getValidatedSenderOd(connection) {
  if (!connection || !connection.transaction) return
  const txnRes = connection.transaction.results.get(this.name)
  if (!txnRes) return
  return txnRes.sender
}

function getRcptOds(connection) {
  if (!connection) return []
  if (!connection.transaction) return []

  const txnR = connection.transaction.results.get(this.name)
  if (!txnR) return []

  return txnR.rcptOds
}

function alreadyMatched(connection) {
  const res = connection.transaction.results.get(this)
  if (!res) return false
  return res.pass && res.pass.length ? true : false
}

async function checkRecipient(next, connection, rcpt) {
  // rcpt is a valid local email address. Some rcpt_to.* plugin has
  // accepted it.

  // inbound only
  if (connection.relaying) return next()

  const errNext = (err) => {
    connection.logerror(this, `check_recipient: ${err}`)
    next()
  }

  if (!rcpt.host) return errNext('rcpt.host unset?')

  // reduce the host portion of the email address to an OD
  const rcptOd = tlds.getOrganizationalDomain(rcpt.host)
  if (!rcptOd) return errNext(`no rcpt od for ${rcpt.host}`)

  connection.transaction.results.push(this, { rcptOds: rcptOd })

  // if no validated sender domain, there's nothing to do...yet
  const senderOd = this.getValidatedSenderOd(connection)
  if (!senderOd) return next()
  if (senderOd in this.cfg.ignoredOds) return errNext(`ignored(${senderOd})`)

  // The sender OD is validated, check Redis for a match
  try {
    const reply = await this.db.hGet(rcptOd, senderOd)
    connection.logdebug(this, `${rcptOd} : ${senderOd} : ${reply}`)
    if (reply) {
      connection.transaction.results.add(this, { pass: rcptOd, count: reply })
    }
    next(null, null, rcptOd)
  } catch (err) {
    this.logerror(err)
    next()
  }
}

async function isDkimAuthenticated(next, connection) {
  const plugin = this
  if (connection.relaying) return next()

  let rcptOds = []

  function errNext(err) {
    connection.logerror(plugin, `is_dkim_authenticated: ${err}`)
    next(null, null, rcptOds)
  }
  function infoNext(msg) {
    connection.loginfo(plugin, `is_dkim_authenticated: ${msg}`)
    next(null, null, rcptOds)
  }

  if (this.alreadyMatched(connection)) return infoNext('already matched')

  // Use validated sender OD if FCrDNS/SPF already ran; otherwise fall back
  // to the raw MAIL FROM domain so DKIM can serve as standalone auth.
  let senderOd = this.getValidatedSenderOd(connection)
  if (!senderOd) {
    senderOd = this.getSenderDomainByTxn(connection.transaction)
    if (!senderOd) return errNext('no sender_od')
  }
  if (senderOd in this.cfg.ignoredOds)
    return infoNext(`ignored(${senderOd})`)

  rcptOds = this.getRcptOds(connection)
  if (!rcptOds || !rcptOds.length) return errNext('no rcpt_ods')

  const dkim = connection.transaction.results.get('dkim')
  if (!dkim) return infoNext('no dkim results')
  if (!dkim.pass || !dkim.pass.length) return infoNext('no dkim pass')

  try {
    const multi = this.db.multi()
    let dkimMatched = false

    for (const pas of dkim.pass) {
      const dkimOd = tlds.getOrganizationalDomain(pas)
      if (dkimOd === senderOd) {
        dkimMatched = true
        connection.transaction.results.add(this, {
          sender: senderOd,
          auth: 'dkim',
        })
        for (const rcptOd of rcptOds) {
          multi.hGet(rcptOd, senderOd)
        }
        break // one matching DKIM signature is enough
      }
    }

    if (!dkimMatched) return infoNext('no dkim pass matching sender_od')

    const replies = await multi.exec()
    for (let j = 0; j < rcptOds.length; j++) {
      if (!replies[j]) continue
      connection.transaction.results.add(this, {
        pass: rcptOds[j],
        count: replies[j],
        emit: true,
      })
    }
    next(null, null, rcptOds)
  } catch (err) {
    connection.logerror(this, err)
    errNext(err)
  }
}

function hasFcrdnsMatch(senderOd, connection) {
  if (!senderOd) return false
  const fcrdns = connection.results.get('fcrdns')
  if (!fcrdns) return false
  if (!fcrdns.fcrdns) return false

  connection.logdebug(this, fcrdns.fcrdns)

  let mailHost = fcrdns.fcrdns
  if (Array.isArray(mailHost)) mailHost = fcrdns.fcrdns[0]

  const fcrdnsOd = tlds.getOrganizationalDomain(mailHost)
  if (fcrdnsOd !== senderOd) return false

  connection.transaction.results.add(this, {
    sender: senderOd,
    auth: 'fcrdns',
    emit: true,
  })
  return true
}

function hasSpfMatch(senderOd, connection) {
  if (!senderOd) return false
  let spf = connection.results.get('spf')
  if (spf && spf.domain && spf.result === 'Pass') {
    // scope=helo (HELO/EHLO)
    if (tlds.getOrganizationalDomain(spf.domain) === senderOd) {
      connection.transaction.results.add(this, { sender: senderOd })
      return true
    }
  }

  spf = connection.transaction.results.get('spf')
  if (spf && spf.domain && spf.result === 'Pass') {
    // scope=mfrom (MAIL FROM)
    if (tlds.getOrganizationalDomain(spf.domain) === senderOd) {
      connection.transaction.results.add(this, {
        sender: senderOd,
        auth: 'spf',
        emit: true,
      })
      return true
    }
  }

  return false
}

export { alreadyMatched, checkRecipient, getRcptOds, getRecipientDomainsByTxn, getSenderDomainByTxn, getValidatedSenderOd, hasFcrdnsMatch, hasSpfMatch, isAuthenticated, isDkimAuthenticated, loadSenderIni, register, updateSender }

const plugin = { alreadyMatched, checkRecipient, getRcptOds, getRecipientDomainsByTxn, getSenderDomainByTxn, getValidatedSenderOd, hasFcrdnsMatch, hasSpfMatch, isAuthenticated, isDkimAuthenticated, loadSenderIni, register, updateSender }
export default plugin
