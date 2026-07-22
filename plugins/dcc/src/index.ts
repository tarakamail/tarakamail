import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'

import net from 'node:net'
// dcc client
// http://www.dcc-servers.net/dcc/dcc-tree/dccifd.html

function register() {
  this.loadDccIni()
  // explicit hook (not magic hook_data_post) so the plugin can be inherited;
  // don't rename. guarded so inheritors don't re-register. haraka/Haraka#3604
  if (this.name === 'dcc') this.registerHook('data_post', 'dcc_data_post')
}

function loadDccIni() {
  this.cfg = this.config.get('dcc.ini', () => {
    this.loadDccIni()
  })
  this.setConnectOpts()
}

// Resolve the dccifd connection target once per (re)load, not per message: a
// unix socket `path`, else `host`/`port`. haraka/Haraka#3604
function setConnectOpts() {
  const c = this.cfg.dccifd ?? {}
  this.connectOpts = c.path ? { path: c.path } : { host: c.host, port: c.port }
}

function getHost(host) {
  switch (host) {
    case 'Unknown':
    case 'NXDOMAIN':
    case 'DNSERROR':
    case undefined:
      return undefined
    default:
      return host
  }
}

function shouldTrain(txn) {
  if (txn.notes.trainingMode && txn.notes.trainingMode === 'spam')
    return ' spam'
  return ''
}

function humanResult(code) {
  switch (code) {
    case 'A':
      return 'Accept'
    case 'G':
      return 'Greylist'
    case 'R':
      return 'Reject'
    case 'S':
      return 'Accept some'
    case 'T':
      return 'Temp fail'
  }
}

function getResult(c, result) {
  const plugin = this

  // Get result code
  switch (result) {
    case 'A':
    // Accept, fall through
    case 'G':
    // Greylist, fall through
    case 'R':
    // Reject, fall through
    case 'S':
    // Accept for some recipients, fall through
    case 'T':
      // Temporary failure
      break
    default:
      c.logerror(plugin, 'invalid result: ' + result)
      break
  }
  return result
}

function humanDisposition(code) {
  switch (code) {
    case 'A':
      return 'Accept'
    case 'G':
      return 'Greylist/Discard'
    case 'R':
      return 'Reject'
  }
}

function getDisposition(c, disposition) {
  const plugin = this

  switch (disposition) {
    case 'A': // Deliver the message
    case 'G': // Discard the message during greylist embargo
    case 'R': // Discard the message as spam
      break
    default:
      c.logerror(plugin, 'invalid disposition: ' + disposition)
      break
  }

  return disposition
}

function getRequestHeaders(conn, training) {
  const txn = conn.transaction
  const host = this.getHost(conn.remote.host)

  const headers = [
    'header' + training,
    conn.remote.ip + (host ? '\r' + host : ''),
    conn.hello.host,
    txn.mailFrom.address,
    txn.rcptTo
      .map((rcpt) => {
        return rcpt.address
      })
      .join('\r'),
  ].join('\n')

  conn.logdebug(this, 'sending protocol headers: ' + headers)
  return headers + '\n\n'
}

function getResponseHeaders(c, rl) {
  // Read headers
  const headers = []
  for (let i = 0; i < rl.length; i++) {
    if (/^\s/.test(rl[i]) && headers.length) {
      // Continuation
      headers[headers.length - 1] += rl[i]
    } else {
      if (rl[i]) headers.push(rl[i])
    }
  }
  c.logdebug(this, 'found ' + headers.length + ' headers')

  for (let h = 0; h < headers.length; h++) {
    const header = headers[h].toString('utf8').trim()
    let match
    if ((match = /^([^: ]+):\s*((?:.|[\r\n])+)/.exec(header))) {
      c.transaction.addHeader(match[1], match[2])
    } else {
      c.logerror(this, 'header did not match regexp: ' + header)
    }
  }

  return headers
}

function dccDataPost(next, connection) {
  const plugin = this
  const txn = connection.transaction
  if (!txn) return next()

  // Fix-up rDNS for DCC
  const training = plugin.shouldTrain(txn)
  let response = ''
  let client

  // Idempotent terminal handler: error and end can both fire, so guard next().
  // unpipe() before destroy() — see haraka/message-stream#22.
  let calledNext = false
  const nextOnce = (code, msg) => {
    if (txn?.messageStream) txn.messageStream.unpipe()
    if (client && !client.destroyed) client.destroy()
    if (calledNext) return
    calledNext = true
    return code ? next(code, msg) : next()
  }

  function onConnect() {
    // the transaction can vanish during the async connect; building headers
    // without it throws here, which would crash the worker (not caught by the
    // plugin runner). Bail to CONT instead.
    if (!connection.transaction) return nextOnce()
    connection.logdebug(plugin, 'connected to dcc')

    this.write(plugin.getRequestHeaders(connection, training), () => {
      connection.transaction.messageStream.pipe(client)
    })
  }

  client = net.createConnection(plugin.connectOpts, onConnect)

  client
    .on('error', function (err) {
      connection.logerror(plugin, err.message)
      nextOnce()
    })
    .on('data', function (chunk) {
      response += chunk.toString('utf8')
    })
    .on('end', function () {
      if (!connection.transaction) return nextOnce() // client gone
      const parsed = plugin.parseDcc(connection, response)
      if (!parsed) {
        connection.logwarn(plugin, `invalid response: ${response}`)
        return nextOnce()
      }
      connection.logdebug(plugin, 'got response: ' + response)
      nextOnce(...plugin.handleDcc(connection, parsed, training))
    })
}

// parse a raw dccifd response into { result, disposition, headers }
// reusable by inheriting plugins, see haraka/Haraka#3604
function parseDcc(connection, raw) {
  if (!connection.transaction) return null
  const rl = String(raw).split('\n')
  if (rl.length < 2) return null
  const result = this.getResult(connection, rl.shift())
  const disposition = this.getDisposition(connection, rl.shift())
  const headers = this.getResponseHeaders(connection, rl)
  return { result, disposition, headers }
}

// annotate the transaction with a parsed DCC result. I/O-free, reusable by
// inheriting plugins, see haraka/Haraka#3604
function handleDcc(connection, parsed, training) {
  if (!connection.transaction || !parsed) return []
  connection.transaction.results.add(this, {
    training: training ? true : false,
    result: this.humanResult(parsed.result),
    disposition: this.humanDisposition(parsed.disposition),
    headers: parsed.headers,
  })
  connection.loginfo(
    this,
    `training=${training ? 'Y' : 'N'} result=${parsed.result} ` +
      `disposition=${parsed.disposition} headers=${parsed.headers.length}`,
  )
  return []
}

export { dccDataPost, getDisposition, getHost, getRequestHeaders, getResponseHeaders, getResult, handleDcc, humanDisposition, humanResult, loadDccIni, parseDcc, register, setConnectOpts, shouldTrain }

const plugin = { dccDataPost, getDisposition, getHost, getRequestHeaders, getResponseHeaders, getResult, handleDcc, humanDisposition, humanResult, loadDccIni, parseDcc, register, setConnectOpts, shouldTrain }
export default plugin
