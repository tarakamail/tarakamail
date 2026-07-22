import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'

import { parseHeader } from '@tarakamail/core/address'

import fs from 'node:fs/promises'
import path from 'node:path'

import dkim from './dkim'


const { DKIMVerifyStream, DKIMSignStream } = dkim

function register() {
  const plugin = this
  this.loadDkimIni()

  dkim.DKIMObject.prototype.debug = (str) => {
    plugin.logdebug(str)
  }

  DKIMVerifyStream.prototype.debug = (str) => {
    plugin.logdebug(str)
  }

  if (this.cfg.verify.enabled) {
    this.registerHook('data_post', 'dkim_verify')
  }

  if (this.cfg.sign.enabled) {
    this.registerHook('queue_outbound', 'hook_pre_send_trans_email')
  }
}

function loadDkimIni() {
  this.cfg = this.config.get(
    'dkim.ini',
    {
      booleans: ['-sign.enabled', '+verify.enabled'],
    },
    () => {
      this.loadDkimIni()
    },
  )

  if (this.cfg.verify === undefined) this.cfg.verify = {}
  if (!this.cfg.verify.timeout) {
    this.cfg.verify.timeout = this.timeout ? this.timeout - 1 : 29
  }

  this.loadDkimDefaultKey()
  this.cfg.headersToSign = this.getHeadersToSign()
}

function loadDkimDefaultKey() {
  this.privateKey = this.config
    .get('dkim.private.key', 'data', () => {
      this.loadDkimDefaultKey()
    })
    .join('\n')
}

function loadKey(file) {
  return this.config.get(file, 'data').join('\n')
}

function hookPreSendTransEmail(next, connection) {
  if (!this.cfg.sign.enabled) return next()
  if (!connection?.transaction) return next()

  if (connection.transaction.notes?.dkimSigned) {
    connection.logdebug(this, 'already signed')
    return next()
  }

  this.signMessage(connection, next).catch((err) => {
    connection.logerror(this, `${err.message}`)
    next()
  })
}

async function signMessage(connection, next) {
  const props = await this.getSignProperties(connection)

  if (!connection?.transaction) return next()
  if (!props || !this.hasKeyData(connection, props)) return next()

  connection.logdebug(this, `domain: ${props.domain}`)

  const txn = connection.transaction
  props.headers = this.cfg.headersToSign
  props.bodyCanon = this.cfg.canon?.body || 'simple'

  try {
    const dkimHeader = await this.runSignStream(txn, props)
    connection.loginfo(this, `signed for ${props.domain}`)
    txn.results.add(this, { pass: dkimHeader })
    txn.addHeader('DKIM-Signature', dkimHeader)
    connection.transaction.notes.dkimSigned = true
    // Defensive unpipe — see haraka/message-stream#22.
    txn.messageStream.unpipe()
    next()
  } catch (err) {
    txn.results.add(this, { err: err.message })
    txn.messageStream.unpipe()
    next(err)
  }
}

function runSignStream(txn, props) {
  return new Promise((resolve, reject) => {
    txn.messageStream.pipe(
      new DKIMSignStream(props, txn.header, (err, dkimHeader) => {
        if (err) return reject(err)
        resolve(dkimHeader)
      }),
      {}, // options
    )
  })
}

async function getSignProperties(connection) {
  if (!connection.transaction) return

  const domain = this.getSenderDomain(connection)

  if (!domain) {
    connection.transaction.results.add(this, {
      msg: 'sending domain not detected',
      emit: true,
    })
  }

  const props = { domain }

  let keydir
  try {
    keydir = await this.getKeyDir(connection, domain)
  } catch (err) {
    connection.logerror(
      this,
      `Error getting DKIM key_dir for ${domain}: ${err}`,
    )
    return props
  }

  if (!connection.transaction) return props

  // a directory for ${domain} exists
  if (keydir) {
    props.domain = path.basename(keydir) // keydir might be apex (vs sub)domain
    props.privateKey = this.loadKey(
      path.join('dkim', props.domain, 'private'),
    )
    props.selector = this.loadKey(
      path.join('dkim', props.domain, 'selector'),
    ).trim()

    if (!props.selector) {
      connection.transaction.results.add(this, {
        err: `missing selector for domain ${domain}`,
      })
    }
    if (!props.privateKey) {
      connection.transaction.results.add(this, {
        err: `missing dkim private_key for domain ${domain}`,
      })
    }

    // AND has correct files
    if (props.selector && props.privateKey) return props
  }

  // try [default / single domain] configuration
  if (this.cfg.sign.domain && this.cfg.sign.selector && this.privateKey) {
    connection.transaction.results.add(this, {
      msg: 'using default key',
      emit: true,
    })

    props.domain = this.cfg.sign.domain
    props.privateKey = this.privateKey
    props.selector = this.cfg.sign.selector

    return props
  }

  connection.transaction?.results.add(this, {
    err: 'no valid DKIM properties found',
  })
  return props
}

// Resolve the most specific config/dkim/<domain> directory that exists,
// walking from the full host up the label hierarchy (e.g. mail.example.com,
// then example.com). The walk stops at two labels so we never match a
// single-label TLD directory like config/dkim/com/. Admins who need
// public-suffix-aware behavior (e.g. distinguishing example.co.uk from
// co.uk) should configure explicit per-domain directories.
async function getKeyDir(connection, domain) {
  if (!domain) return

  const dkimDir = this.dkimKeyDir ?? path.resolve(this.config.rootPath, 'dkim')
  const labels = domain.split('.')

  // i <= labels.length - 2 keeps at least 2 labels in the candidate.
  for (let i = 0; i <= labels.length - 2; i++) {
    const filePath = path.resolve(dkimDir, labels.slice(i).join('.'))
    try {
      const stats = await fs.stat(filePath)
      if (stats.isDirectory()) {
        connection.logdebug(this, filePath)
        return filePath
      }
    } catch {
      // not found / not accessible — try the next, less specific label
    }
  }

  connection.logdebug(this, undefined)
}

function hasKeyData(conn, props) {
  let missing = undefined

  // Make sure we have all the relevant configuration
  if (!props.privateKey) {
    missing = 'private key'
  } else if (!props.selector) {
    missing = 'selector'
  } else if (!props.domain) {
    missing = 'domain'
  }

  if (missing) {
    if (props.domain) {
      conn.lognotice(this, `skipped: no ${missing} for ${props.domain}`)
    } else {
      conn.lognotice(this, `skipped: no ${missing}`)
    }
    return false
  }

  conn.logprotocol(
    this,
    `using selector: ${props.selector} at domain ${props.domain}`,
  )
  return true
}

function getHeadersToSign() {
  if (!this.cfg?.sign?.headers) return ['from']

  const headers = this.cfg.sign.headers
    .toLowerCase()
    .replace(/\s+/g, '')
    .split(/[,;:]/)

  // From MUST be present
  if (!headers.includes('from')) headers.push('from')

  return headers
}

function getSenderDomain(connection) {
  const txn = connection?.transaction
  if (!txn) return

  // fallback: use the Envelope FROM when From header parsing fails
  const envelopeDomain = this.envelopeDomain(connection, txn)

  // In case of forwarding, only use the Envelope
  if (txn.notes.forward) return envelopeDomain
  if (!txn.header) return envelopeDomain

  // The DKIM signing key should be aligned with the domain in the From
  // header (see DMARC). Try to parse the domain from there.
  const fromHdr = txn.header.getDecoded('From')
  if (!fromHdr) return envelopeDomain

  // The From header can contain multiple addresses and should be
  // parsed as described in RFC 2822 3.6.2.
  const addrs = this.parseAddressHeader(connection, fromHdr)
  if (!addrs || !addrs.length) return envelopeDomain

  // If From has a single, resolvable address, we're done
  if (addrs.length === 1 && addrs[0].host) {
    return addrs[0].host.toLowerCase()
  }

  // Multiple addresses (or an unresolvable group): use the domain in the
  // Sender header, falling back to the Envelope.
  return this.senderHeaderDomain(connection, txn) ?? envelopeDomain
}

function envelopeDomain(connection, txn) {
  if (!txn.mailFrom?.host) return
  try {
    return txn.mailFrom.host.toLowerCase()
  } catch (e) {
    connection.logerror(this, e)
  }
}

function parseAddressHeader(connection, hdr) {
  try {
    return parseHeader(hdr)
  } catch (ignore) {
    connection.logerror(
      this,
      `@haraka/email-address failed to parse From header: ${hdr}`,
    )
  }
}

function senderHeaderDomain(connection, txn) {
  const sender = txn.header.getDecoded('Sender')
  if (!sender) return
  try {
    return parseHeader(sender)?.[0]?.host?.toLowerCase()
  } catch (e) {
    connection.logerror(this, e)
  }
}

function dkimVerify(next, connection) {
  if (!this.cfg.verify.enabled) return next()

  const txn = connection?.transaction
  if (!txn) return next()

  this.verifyMessage(connection, txn).then(
    (args) => {
      // Defensive unpipe — see haraka/message-stream#22.
      txn.messageStream.unpipe()
      next(...args)
    },
    (err) => {
      txn.results.add(this, { err })
      txn.messageStream.unpipe()
      next()
    },
  )
}

function runVerifyStream(txn) {
  return new Promise((resolve, reject) => {
    const verifier = new DKIMVerifyStream(
      this.cfg.verify,
      (err, result, results) => {
        if (err) return reject(err)
        resolve(results)
      },
    )
    txn.messageStream.pipe(verifier, { lineEndings: '\r\n' })
  })
}

// Runs verification and records results. Resolves to the args array to
// pass to next() (empty, or [CONT, 'no/bad signature']).
async function verifyMessage(connection, txn) {
  const results = await this.runVerifyStream(txn)

  if (!results || results.length === 0) {
    txn.results.add(this, { skip: 'no/bad signature' })
    return [CONT, 'no/bad signature']
  }

  connection.logdebug(this, JSON.stringify(results))
  txn.notes.dkimResults = results // Store results for other plugins

  for (const res of results) {
    let resErr = ''
    if (res.error) resErr = ` (${res.error})`
    connection.authResults(
      `dkim=${res.result}${resErr} header.i=${res.identity} header.d=${res.domain} header.s=${res.selector}`,
    )
    connection.loginfo(
      this,
      `identity="${res.identity}" domain="${res.domain}" selector="${res.selector}" result=${res.result} ${resErr}`,
    )

    // save to ResultStore
    const rsTidy = {
      domain: res.domain,
      identity: res.identity,
      selector: res.selector,
    }

    if (res.result === 'pass') rsTidy.pass = res.domain
    if (res.result === 'fail') rsTidy.fail = res.domain
    if (res.error) rsTidy.err = res.error

    txn.results.add(this, rsTidy)
  }

  return []
}

export { dkimVerify, envelopeDomain, getHeadersToSign, getKeyDir, getSenderDomain, getSignProperties, hasKeyData, hookPreSendTransEmail, loadDkimDefaultKey, loadDkimIni, loadKey, parseAddressHeader, register, runSignStream, runVerifyStream, senderHeaderDomain, signMessage, verifyMessage }

const plugin = { dkimVerify, envelopeDomain, getHeadersToSign, getKeyDir, getSenderDomain, getSignProperties, hasKeyData, hookPreSendTransEmail, loadDkimDefaultKey, loadDkimIni, loadKey, parseAddressHeader, register, runSignStream, runVerifyStream, senderHeaderDomain, signMessage, verifyMessage }
export default plugin
