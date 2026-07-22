import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'

import net from 'node:net'

import utils from '@tarakamail/core/utils'
import netUtils from '@tarakamail/core/net'

// Call spamassassin via spamd


function register() {
  this.loadSpamassassinIni()
  // explicit hook (not magic hook_data_post) so the plugin can be inherited;
  // don't rename. guarded so inheritors don't re-register. haraka/Haraka#3604
  if (this.name === 'spamassassin')
    this.registerHook('data_post', 'spamassassin_data_post')
}

function loadSpamassassinIni() {
  this.cfg = this.config.get(
    'spamassassin.ini',
    {
      booleans: [
        '+add_headers',
        '+check.authenticated',
        '+check.private_ip',
        '+check.local_ip',
        '+check.relay',

        '-defer.error',
        '-defer.connect_timeout',
        '-defer.scan_timeout',
      ],
    },
    () => {
      this.loadSpamassassinIni()
    },
  )

  const defaults = {
    spamdSocket: 'localhost:783',
    maxSize: 500000,
    oldHeadersAction: 'rename',
    subjectPrefix: '*** SPAM ***',
    spamcAuthHeader: 'X-Haraka-Relay',
  }

  for (const key in defaults) {
    if (this.cfg.main[key]) continue
    this.cfg.main[key] = defaults[key]
  }

  for (const item of [
    'reject_threshold',
    'relay_reject_threshold',
    'munge_subject_threshold',
    'max_size',
  ]) {
    if (!this.cfg.main[item]) continue
    this.cfg.main[item] = Number(this.cfg.main[item])
  }
}

function spamassassinDataPost(next, connection) {
  if (this.shouldSkip(connection)) return next()

  const txn = connection.transaction
  txn.removeHeader(this.cfg.main.spamcAuthHeader) // just to be safe

  const username = this.getSpamdUsername(connection)
  const headers = this.getSpamdHeaders(connection, username)
  const socket = this.getSpamdSocket(next, connection, headers)

  const lines = []
  const start = Date.now()

  socket.on('line', (line) => {
    connection.logprotocol(this, `Spamd C: ${line}`)
    lines.push(line.replace(/\r?\n/, ''))
  })

  socket.once('end', () => {
    if (!connection.transaction) return socket.nextOnce() // client gone
    const spamdResponse = this.parseSpamassassin(lines.join('\n'))
    socket.nextOnce(
      ...this.handleSpamassassin(connection, spamdResponse, start),
    )
  })
}

// parse a raw spamd response into a result object. reusable by inheriting
// plugins (e.g. @haraka/plugin-ecsd). See haraka/Haraka#3604.
function parseSpamassassin(raw) {
  const spamdResponse = { headers: {} }
  let state = 'line0'
  let lastHeader
  for (const line of String(raw).split(/\r?\n/)) {
    if (state === 'line0') {
      spamdResponse.line0 = line
      state = 'response'
    } else if (state === 'response') {
      if (line.match(/\S/)) {
        const matches = line.match(
          /Spam: (True|False) ; (-?\d+\.\d) \/ (-?\d+\.\d)/,
        )
        if (matches) {
          spamdResponse.flag = matches[1] === 'True'
          spamdResponse.score = matches[2]
          spamdResponse.reqd = matches[3]
        }
      } else {
        state = 'headers'
      }
    } else if (state === 'headers') {
      const m = line.match(/^X-Spam-([\x21-\x39\x3B-\x7E]+):\s*(.*)/)
      if (m) {
        lastHeader = m[1]
        spamdResponse.headers[m[1]] = m[2]
        continue
      }
      let fold
      if (lastHeader && (fold = line.match(/^(\s+.*)/))) {
        spamdResponse.headers[lastHeader] += `\r\n${fold[1]}`
        continue
      }
      lastHeader = ''
    }
  }
  extractTests(spamdResponse)
  return spamdResponse
}

function extractTests(spamdResponse) {
  if (spamdResponse.headers?.Tests) {
    spamdResponse.tests = spamdResponse.headers.Tests.replace(/\s/g, '')
    return
  }
  // SpamAssassin omits a space before autolearn= on folded header lines, so
  // don't match autolearn onwards.
  if (spamdResponse.headers?.Status) {
    const tests = /tests=((?:(?!autolearn)[^ ])+)/.exec(
      spamdResponse.headers.Status.replace(/\r?\n\t/g, ''),
    )
    if (tests) spamdResponse.tests = tests[1]
  }
}

// handle a parsed spamd response (annotate + headers + reject decision).
// I/O-free so inheriting plugins can reuse it; returns next() args ([] = CONT).
// See haraka/Haraka#3604.
function handleSpamassassin(connection, spamdResponse, start) {
  const txn = connection.transaction
  if (!txn) return []

  txn.notes.spamassassin = spamdResponse
  connection.results.add(this, {
    time: start === undefined ? undefined : (Date.now() - start) / 1000,
    flag: spamdResponse.flag,
  })

  this.fixupOldHeaders(txn)
  this.doHeaderUpdates(connection, spamdResponse)
  this.logResults(connection, spamdResponse)

  const exceedsErr = this.scoreTooHigh(connection, spamdResponse)
  if (exceedsErr) return [DENY, exceedsErr]

  this.mungeSubject(connection, spamdResponse.score)
  return []
}

function fixupOldHeaders(txn) {
  const action = this.cfg.main.oldHeadersAction
  const { headers } = txn.notes.spamassassin

  let key
  switch (action) {
    case 'keep':
      break
    case 'drop':
      for (key in headers) {
        if (!key) continue
        txn.removeHeader(`X-Spam-${key}`)
      }
      break
    // case 'rename':
    default:
      for (key in headers) {
        if (!key) continue
        key = `X-Spam-${key}`
        const oldVal = txn.header.get(key)
        txn.removeHeader(key)
        if (oldVal) {
          // plugin.logdebug(plugin, `header: ${key}, ${old_val}`);
          txn.addHeader(key.replace(/^X-/, 'X-Old-'), oldVal)
        }
      }
      break
  }
}

function mungeSubject(conn, score) {
  const munge = this.cfg.main.mungeSubjectThreshold
  if (!munge) return
  if (parseFloat(score) < parseFloat(munge)) return

  const subj = conn.transaction.header.get('Subject')
  const subjectRe = new RegExp(
    `^${utils.regexpEscape(this.cfg.main.subjectPrefix)}`,
  )
  if (subjectRe.test(subj)) return // prevent double munge

  conn.transaction.removeHeader('Subject')
  conn.transaction.addHeader(
    'Subject',
    `${this.cfg.main.subjectPrefix} ${subj}`,
  )
}

function doHeaderUpdates(conn, spamdResponse) {
  if (spamdResponse.flag) {
    // X-Spam-Flag is added by SpamAssassin
    conn.transaction.removeHeader('precedence')
    conn.transaction.addHeader('Precedence', 'junk')
  }

  const modern = this.cfg.main.modernStatusSyntax
  if (!this.cfg.main.addHeaders) return

  for (const key in spamdResponse.headers) {
    if (!key || key === '' || key === undefined) continue
    let val = spamdResponse.headers[key]
    if (val === undefined) {
      val = ''
    }

    if (key === 'Status' && !modern) {
      const legacy = spamdResponse.headers[key].replace(/ score=/, ' hits=')
      conn.transaction.addHeader('X-Spam-Status', legacy)
      continue
    }
    if (val === '') continue
    conn.transaction.addHeader(`X-Spam-${key}`, val)
  }
}

function scoreTooHigh(conn, spamdResponse) {
  const { score } = spamdResponse
  if (conn.relaying) {
    const rmax = this.cfg.main.relayRejectThreshold
    if (rmax && score >= rmax) {
      return 'spam score exceeded relay threshold'
    }
  }

  const max = this.cfg.main.rejectThreshold
  if (max && score >= max) return 'spam score exceeded threshold'

  return ''
}

function getSpamdUsername(conn) {
  let user = conn.transaction.notes.spamdUser // 1st priority
  if (user && user !== undefined) return user

  if (!this.cfg.main.spamdUser) return 'default' // when not defined
  user = this.cfg.main.spamdUser

  // Enable per-user SA prefs
  if (user === 'first-recipient') {
    // special cases
    return conn.transaction.rcptTo[0].address
  }
  if (user === 'all-recipients') {
    throw 'Unimplemented'
    // TODO: pass the message through SA for each recipient. Then apply
    // the least strict result to the connection. That is useful when
    // one user blacklists a sender that another user wants to get mail
    // from. If this is something you care about, this is the spot.
  }
  return user
}

function getSpamdHeaders(conn, username) {
  // http://svn.apache.org/repos/asf/spamassassin/trunk/spamd/PROTOCOL
  const headers = [
    'HEADERS SPAMC/1.4',
    `User: ${username}`,
    '',
    `X-Envelope-From: ${conn.transaction.mailFrom.address}`,
    `X-Haraka-UUID: ${conn.transaction.uuid}`,
  ]
  if (conn.relaying) {
    headers.push(`${this.cfg.main.spamcAuthHeader}: true`)
  }

  return headers
}

function getSpamdSocket(next, conn, headers) {
  const plugin = this
  const txn = conn.transaction

  const socket = new net.Socket()
  socket.isConnected = false
  netUtils.addLineProcessor(socket)
  const resultsTimeout = parseInt(plugin.cfg.main.resultsTimeout) || 300

  // Idempotent terminal handler; exposed on the socket so hook_data_post's
  // 'end' handler shares the guard. unpipe() before destroy() — see
  // haraka/message-stream#22.
  let calledNext = false
  socket.nextOnce = function (code, msg) {
    if (txn?.messageStream) txn.messageStream.unpipe()
    if (!socket.destroyed) socket.destroy()
    if (calledNext) return
    calledNext = true
    if (code) return next(code, msg)
    return next()
  }

  socket.on('connect', function () {
    // Abort if the transaction is gone
    if (!txn) {
      plugin.logwarn(conn, 'Transaction gone, cancelling SPAMD connection')
      socket.end()
      return
    }

    this.isConnected = true
    // Reset timeout
    this.setTimeout(resultsTimeout * 1000)
    socket.write(`${headers.join('\r\n')}\r\n`)
    conn.transaction.messageStream.pipe(socket)
  })

  socket.on('error', (err) => {
    if (txn) txn.results.add(plugin, { err: `socket error: ${err.message}` })
    if (plugin.cfg.defer.error)
      return socket.nextOnce(DENYSOFT, 'spamd scan error')
    return socket.nextOnce()
  })

  socket.on('timeout', function () {
    if (!this.isConnected) {
      if (txn) txn.results.add(plugin, { err: `socket connect timeout` })
      if (plugin.cfg.defer.connectTimeout)
        return socket.nextOnce(DENYSOFT, 'spamd connect timeout')
    } else {
      if (txn) txn.results.add(plugin, { err: `timeout waiting for results` })
      if (plugin.cfg.defer.scanTimeout)
        return socket.nextOnce(DENYSOFT, 'spamd scan timeout')
    }
    return socket.nextOnce()
  })

  const connectTimeout = parseInt(plugin.cfg.main.connectTimeout) || 30
  socket.setTimeout(connectTimeout * 1000)

  const ep = netUtils.endpoint(plugin.cfg.main.spamdSocket, 783)
  if (ep instanceof Error) throw ep
  if (ep.path) {
    socket.connect(ep.path)
  } else {
    socket.connect(ep.port, ep.host)
  }

  return socket
}

function logResults(conn, spamdResponse) {
  const cfg = this.cfg.main
  const rejectThreshold = conn.relaying
    ? cfg.relayRejectThreshold || cfg.rejectThreshold
    : cfg.rejectThreshold

  const humanText =
    `status=${spamdResponse.flag ? 'Yes' : 'No'}` +
    `, score=${spamdResponse.score}` +
    `, required=${spamdResponse.reqd}` +
    `, reject=${rejectThreshold}` +
    `, tests="${spamdResponse.tests}"`

  conn.transaction.results.add(this, {
    human: humanText,
    score: parseFloat(spamdResponse.score),
    required: parseFloat(spamdResponse.reqd),
    reject: rejectThreshold,
    tests: spamdResponse.tests,
    emit: true,
  })
}

function shouldSkip(connection = {}) {
  const { transaction } = connection
  if (!transaction) return true

  // a message might be skipped for multiple reasons, store each in results
  let result = false // default

  const max = this.cfg.main.maxSize
  if (max) {
    const size = connection.transaction.dataBytes
    if (size > max) {
      connection.transaction.results.add(this, {
        skip: `size ${utils.prettySize(size)} exceeds max: ${utils.prettySize(max)}`,
      })
      result = true
    }
  }

  if (this.cfg.check.authenticated == false && connection.notes.authUser) {
    connection.transaction.results.add(this, { skip: 'authed' })
    result = true
  }

  if (this.cfg.check.relay == false && connection.relaying) {
    connection.transaction.results.add(this, { skip: 'relay' })
    result = true
  }

  if (this.cfg.check.localIp == false && connection.remote.isLocal) {
    connection.transaction.results.add(this, { skip: 'local_ip' })
    result = true
  }

  if (this.cfg.check.privateIp == false && connection.remote.isPrivate) {
    if (this.cfg.check.localIp == true && connection.remote.isLocal) {
      // local IPs are included in private IPs
    } else {
      connection.transaction.results.add(this, { skip: 'private_ip' })
      result = true
    }
  }

  return result
}

export { doHeaderUpdates, fixupOldHeaders, getSpamdHeaders, getSpamdSocket, getSpamdUsername, handleSpamassassin, loadSpamassassinIni, logResults, mungeSubject, parseSpamassassin, register, scoreTooHigh, shouldSkip, spamassassinDataPost }

const plugin = { doHeaderUpdates, fixupOldHeaders, getSpamdHeaders, getSpamdSocket, getSpamdUsername, handleSpamassassin, loadSpamassassinIni, logResults, mungeSubject, parseSpamassassin, register, scoreTooHigh, shouldSkip, spamassassinDataPost }
export default plugin
