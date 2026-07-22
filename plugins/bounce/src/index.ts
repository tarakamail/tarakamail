import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/constants'

import crypto from 'node:crypto'
import spfLib from './lib/spf'
import validationLib from './lib/validation'



const maxHashAgeDays = 6

function register() {
  this.loadBounceIni()
  this.loadBounceBadRcpt()
  this.loadBounceWhitelist()

  this.registerHook('mail', 'check_null_sender', -5)
  this.registerHook('mail', 'reject_all')
  this.registerHook('rcpt_ok', 'bad_rcpt')
  this.registerHook('data', 'single_recipient')
  this.registerHook('data', 'bounce_spf_enable')
  // must run before the Headers plugin's invalid_return_path() which removes Return-Path headers.
  this.registerHook('data_post', 'empty_return_path', -5)
  this.registerHook('data_post', 'create_validation_hash')
  this.registerHook('data_post', 'validate_bounce')
  // must run after validate_bounce
  this.registerHook('data_post', 'bounce_spf')
}

function loadBounceIni() {
  this.cfg = this.config.get(
    'bounce.ini',
    {
      booleans: [
        '+check.single_recipient',
        '-check.empty_return_path',
        '+check.bounce_spf',
        '-check.hash_validation',
        '+check.hash_date',

        '+reject.single_recipient',
        '-reject.empty_return_path',
        '-reject.bounce_spf',
        '+reject.bad_rcpt',
        '-reject.all_bounces',
        '-reject.hash_validation',
        '-reject.hash_date',

        '-skip.remaining_plugins',
      ],
    },
    () => this.loadBounceIni(),
  )

  this.validateConfig()

  // legacy settings
  const c = this.cfg
  if (c.check.rejectAll) c.reject.allBounces = c.check.rejectAll
}

function validateConfig() {
  const { check, reject, validation } = this.cfg

  if (!validation.maxHashAgeDays) validation.maxHashAgeDays = maxHashAgeDays
  if (!validation.hashAlgorithm) validation.hashAlgorithm = 'sha256'

  // checks need to be enabled for rejects to work
  for (const key of ['singleRecipient', 'emptyReturnPath', 'bounceSpf', 'hashValidation']) {
    if (reject[key] && !check[key]) check[key] = true
  }

  if (!check.hashValidation) return
  if (reject.hashDate && !check.hashDate) check.hashDate = true

  // confirm that hash algorithm is supported
  const algorithms = crypto.getHashes()
  if (!algorithms.includes(validation.hashAlgorithm)) {
    this.logerror(`Bounce validation disabled due to invalid hash algorithm: ${validation.hashAlgorithm}`)
    check.hashValidation = false
    return
  }

  if (!validation.secret || validation.secret === 'your_generated_secret_here') {
    this.logerror(`Bounce validation disabled due to missing secret.`)
    check.hashValidation = false
    return
  }

  if (validation.secret.length < 32) {
    this.logerror('Bounce validation disabled due to secret that is too short.')
    check.hashValidation = false
    return
  }
}

function loadBounceBadRcpt() {
  const rawList = this.config.get('bounce_bad_rcpt', 'list', () => {
    this.loadBounceBadRcpt()
  })

  this.cfg.invalidAddrs = rawList.map((n) => n.toLowerCase())
}

function loadBounceWhitelist() {
  this.cfg.whitelist = this.config.get('bounce_whitelist.json', () => {
    this.loadBounceWhitelist()
  })
}

/*
 * Special cases:
 * - Microsoft Exchange will send mail to distribution groups using a
 *   null sender if the "report_to_originator_enabled" property is false.
 * - Some email providers (e.g., gmx.net) send DMARC reports with a null sender
 * - Some auto-responders send replies with a null sender
 */
function checkNullSender(next, connection) {
  if (!connection?.transaction?.mailFrom) return next()

  const isa = connection.transaction.mailFrom.isNull()
  connection.transaction.results.add(this, {
    isa,
    human: `isa: ${isa ? 'yes' : 'no'}`,
    emit: true,
  })

  next()
}

// Tri-state: true if a bounce (null sender), false if not, undefined before
// check_null_sender has run.
function isABounce(connection) {
  return connection.transaction?.results?.get(this)?.isa
}

function rejectAll(next, connection) {
  if (!connection?.transaction) return next()
  if (!this.cfg.reject.allBounces) return next()
  if (this.shouldSkip(connection)) return next()

  const { transaction } = connection

  transaction.results.add(this, {
    fail: 'bounces_accepted',
    msg: 'Bounces not accepted here',
    emit: true,
  })

  next(DENY, 'Bounces not accepted here')
}

function singleRecipient(next, connection) {
  if (!connection?.transaction) return next()
  if (!this.cfg.check.singleRecipient) return next()
  if (this.shouldSkip(connection)) return next()

  const { transaction } = connection

  if (transaction.rcptTo.length === 1) {
    transaction.results.add(this, { pass: 'single_recipient', emit: true })
    return next()
  }

  connection.loginfo(this, `bounce with too many recipients to: ${transaction.rcptTo.join(',')}`)

  transaction.results.add(this, {
    fail: 'single_recipient',
    msg: 'too many recipients',
    emit: true,
  })

  if (this.cfg.reject.singleRecipient) {
    return next(DENY, 'this bounce message has too many recipients')
  }

  next()
}

/*
 * Per RFC 3834, bounce messages should have an empty Return-Path header.
 * Check for presence and verify that it's missing or '<>'.
 *
 * Special cases:
 * - Microsoft Exchange distribution lists with null sender may include a Return-Path
 */
function emptyReturnPath(next, connection) {
  if (!connection?.transaction) return next()
  if (!this.cfg.check.emptyReturnPath) return next()
  if (this.shouldSkip(connection)) return next()

  const { transaction } = connection

  const rp = transaction.header.get('Return-Path')
  if (!rp || rp === '<>') {
    transaction.results.add(this, { pass: 'empty_return_path' })
    return next()
  }

  transaction.results.add(this, {
    fail: 'empty_return_path',
    msg: 'bounce with non-empty Return-Path',
    emit: true,
  })

  if (this.cfg.reject.emptyReturnPath) {
    return next(DENY, 'bounce with non-empty Return-Path (RFC 3834)')
  }

  next()
}

/*
 * Rejects bounces sent to recipients that should never receive bounces.
 * Rejects when recipient's email address is listed in 'bounce_bad_rcpt'
 */
function badRcpt(next, connection, rcpt) {
  if (!connection?.transaction) return next()
  if (!this.cfg.reject.badRcpt) return next()
  if (this.shouldSkip(connection)) return next()

  const { transaction } = connection

  if (this.cfg.invalidAddrs.includes(rcpt.address.toLowerCase())) {
    transaction.results.add(this, {
      fail: 'bad_rcpt',
      msg: 'rcpt does not accept bounces',
      emit: true,
    })
    return next(DENY, `${rcpt.address} does not accept bounces`)
  }

  transaction.results.add(this, { pass: 'bad_rcpt' })

  next()
}

function bounceSpfEnable(next, connection) {
  if (!connection?.transaction) return next()
  if (this.shouldSkip(connection)) return next()

  if (this.cfg.check.bounceSpf) connection.transaction.parseBody = true
  next()
}

/*
 * SPF validates IP addresses found in bounce message headers.
 *
 * This function:
 * 1. Extracts IP addresses from Received headers in the message body
 * 2. Performs SPF validation for each IP using the recipient's domain
 * 3. Passes when any IP passes SPF
 * 4. Fails if all IPs fail SPF
 *
 * SPF Results:
 * - PASS: Message is accepted (likely a legitimate bounce)
 * - NONE/TEMPERROR/PERMERROR: Check is skipped
 * - NEUTRAL/SOFTFAIL/FAIL: Message fails validation
 */
// Injectable SPF lookup; overridden in tests to avoid live DNS.
let spfLookup = spfLib.defaultLookup

async function bounceSpf(next, connection) {
  if (!connection?.transaction?.body) return next()
  if (!this.cfg.check.bounceSpf) return next()
  if (this.shouldSkip(connection)) return next()
  if (connection.transaction.results.has(this, 'pass', 'validate_bounce')) return next()

  const { transaction } = connection

  // Recurse through all textual parts and store all parsed IPs in a Set
  const ips = spfLib.findReceivedHeaders(transaction.body)
  if (ips.size === 0) {
    connection.loginfo(this, 'No received headers found in message')
    transaction.results.add(this, {
      skip: 'bounceSpf',
      msg: 'no IP addresses found in message',
    })
    return next()
  }

  connection.logdebug(this, `found IPs to check: ${[...ips]}`)

  const verdict = await spfLib.evaluate(ips, transaction.rcptTo[0], this.spfLookup)

  if (verdict.type === 'pass') {
    connection.loginfo(this, `valid bounce originated from ${verdict.ip}`)
    transaction.results.add(this, { pass: 'bounceSpf' })
    return next()
  }

  if (verdict.type === 'skip') {
    transaction.results.add(this, { skip: 'bounceSpf', msg: verdict.msg })
    return next()
  }

  transaction.results.add(this, {
    fail: 'bounceSpf',
    msg: verdict.msg,
    emit: true,
  })
  if (this.cfg.reject.bounceSpf) {
    return next(DENY, 'Invalid bounce (spoofed sender)')
  }
  next()
}

/*
 * Adds a validation hash to outbound emails.
 * This hash will be verified when bounce messages are received.
 *
 * Security considerations:
 * - The secret key must remain confidential
 * - The same secret must be used across all servers in your infrastructure
 * - The hash is time-bound to prevent replay attacks
 * - Uses timing-safe comparison to prevent timing attacks
 *
 * Note: only applies to outbound messages.
 */
function createValidationHash(next, connection) {
  if (!connection?.transaction) return next()
  if (!this.cfg.check.hashValidation) return next()

  const { transaction } = connection

  if (!connection.relaying || this.isABounce(connection)) {
    return next()
  }

  const fromHeader = transaction.header.getDecoded('From')
  const dateHeader = transaction.header.getDecoded('Date')
  const messageIdHeader = transaction.header.getDecoded('Message-ID')

  // are any of these headers missing?
  if (!fromHeader || !dateHeader || !messageIdHeader) return next()

  const hash = validationLib.computeHash(this.cfg.validation.hashAlgorithm, this.cfg.validation.secret, {
    from: fromHeader,
    date: dateHeader,
    messageId: messageIdHeader,
  })

  transaction.addHeader('X-Haraka-Bounce-Validation', hash)

  next()
}

/*
 * Validates a bounce message using hash validation.
 *
 * Security features:
 * - Uses crypto.timingSafeEqual() to prevent timing attacks
 * - Validates bounce age to prevent replay attacks with old messages
 * - Checks that all required headers are present
 * - Ensures hash length matches to prevent buffer comparison issues
 * - Falls back to whitelist checking when hash is missing but headers are present
 *
 * Result states:
 * - pass(validate_bounce): Hash matches and date is valid, bounce is legitimate
 * - fail(validate_bounce): Hash mismatch, missing headers, or not whitelisted
 * - fail(bounce_date): Hash matches but date is expired or invalid
 * - skip(validate_bounce): Whitelisted sender, invalid from header, or missing all headers
 *
 * Special handling:
 * - When validation passes and skip.remaining_plugins is enabled, returns OK to skip remaining plugins
 * - When hash is missing but From/Date/Message-ID are present, checks whitelist
 * - Whitelist supports exact matches and domain wildcards (e.g., *@example.com)
 *
 * Note: This only applies to inbound messages with a null sender.
 */
function validateBounce(next, connection) {
  if (!connection?.transaction?.body) return next()
  if (!this.cfg.check.hashValidation) return next()
  if (this.shouldSkip(connection)) return next()

  const { transaction } = connection
  const headers = validationLib.findBounceHeaders(transaction.body)

  const verdict = validationLib.verify(headers, {
    algorithm: this.cfg.validation.hashAlgorithm,
    secret: this.cfg.validation.secret,
    maxAgeDays: this.cfg.validation.maxHashAgeDays,
    whitelist: this.cfg.whitelist,
    rcpt: transaction.rcptTo[0]?.address?.toLowerCase(),
    fromHeader: transaction.header.getDecoded('From')?.toLowerCase(),
  })

  if (verdict.parseError) {
    connection.loginfo(this, `@haraka/email-address parsing error: ${verdict.parseError}`)
  }

  if (verdict.type === 'pass') {
    transaction.results.add(this, { pass: 'validateBounce' })
    if (this.cfg.skip.remainingPlugins) return next(OK)
    return next()
  }

  if (verdict.type === 'skip') {
    transaction.results.add(this, { skip: 'validateBounce', msg: verdict.msg, emit: verdict.emit })
    return next()
  }

  transaction.results.add(this, { fail: verdict.value, msg: verdict.msg, emit: true })
  if (this.cfg.reject[verdict.rejectOn]) return next(DENY, 'invalid bounce')
  next()
}

// skip checks for outbound emails and non-bounces
function shouldSkip(connection) {
  if (connection.relaying) return true
  return this.isABounce(connection) === false
}

export { badRcpt, bounceSpf, bounceSpfEnable, checkNullSender, createValidationHash, emptyReturnPath, isABounce, loadBounceBadRcpt, loadBounceIni, loadBounceWhitelist, register, rejectAll, shouldSkip, singleRecipient, spfLookup, validateBounce, validateConfig }

const plugin = { badRcpt, bounceSpf, bounceSpfEnable, checkNullSender, createValidationHash, emptyReturnPath, isABounce, loadBounceBadRcpt, loadBounceIni, loadBounceWhitelist, register, rejectAll, shouldSkip, singleRecipient, spfLookup, validateBounce, validateConfig }
export default plugin
