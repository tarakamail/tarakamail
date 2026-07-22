import crypto from 'node:crypto'
import addrparser from '@tarakamail/email-address'


// HMAC over the original message's identifying headers.
function computeHash(algorithm, secret, { from, date, messageId }) {
  return crypto.createHmac(algorithm, secret).update(`${from}:${date}:${messageId}`).digest('hex')
}

// Timing-safe comparison that also distinguishes a length mismatch.
function compareHash(expected, actual) {
  const buf1 = Buffer.from(expected)
  const buf2 = Buffer.from(actual)

  // Length isn't secret, and unequal lengths can never match. Compare byte
  // lengths first: it keeps timingSafeEqual on equal-size buffers (it throws
  // otherwise) and avoids the truncation that hid a longer prefix match.
  if (buf1.length !== buf2.length) {
    return { match: false, msg: 'hash length mismatch' }
  }

  if (crypto.timingSafeEqual(buf1, buf2)) return { match: true }

  return { match: false, msg: 'hash does not match' }
}

// Rejects bounces whose original message is unparseable or older than maxAgeDays.
function isDateValid(date, maxAgeDays) {
  const emailDate = new Date(date)
  if (isNaN(emailDate.getTime())) {
    return { valid: false, msg: 'invalid date header' }
  }

  const age = Math.floor((new Date() - emailDate) / (1000 * 60 * 60 * 24))
  if (age > maxAgeDays) {
    return { valid: false, msg: 'hash is too old' }
  }

  return { valid: true }
}

// Whitelist supports exact From matches and domain wildcards (e.g. *@example.com).
function isWhitelisted(whitelist, rcpt, from) {
  const entries = whitelist[rcpt]
  if (!entries) return false
  if (entries.includes(from)) return true
  return entries.some((addr) => addr.startsWith('*@') && from.endsWith(addr.substring(1)))
}

// Finds the From/Date/Message-ID/validation-hash headers in the bounce body,
// recursing into MIME children until a part carries at least one of them.
function findBounceHeaders(body) {
  const headers = {}

  if (body?.bodytext?.length) {
    headers.from = extractHeader(body.bodytext, 'From')
    headers.date = extractHeader(body.bodytext, 'Date')
    headers.messageId = extractHeader(body.bodytext, 'Message-ID')
    headers.hash = extractHeader(body.bodytext, 'X-Haraka-Bounce-Validation')

    if (headers.from || headers.date || headers.messageId || headers.hash) {
      return headers
    }
  }

  for (const child of body?.children ?? []) {
    const childHdrs = findBounceHeaders(child)
    if (childHdrs.from || childHdrs.date || childHdrs.messageId || childHdrs.hash) {
      return childHdrs
    }
  }

  return headers
}

function extractHeader(bodytext, headerName) {
  if (!bodytext || typeof bodytext !== 'string') return

  const headerRe = new RegExp(
    `^${headerName}:(?<value>[^\r\n]*(?:[\r\n]+[ \t][^\r\n]*)*?)[\r\n]+(?:[a-z\\-]+:|$)`,
    'imu',
  )

  const match = headerRe.exec(bodytext)
  if (!match?.groups?.value) return

  // Unfold: strip leading whitespace on continuation lines and join with spaces.
  return match.groups.value
    .split(/[\r\n]+/u)
    .map((line, i) => (i === 0 ? line : line.replace(/^[ \t]+/u, '')))
    .join(' ')
    .trim()
}

function fail(value, msg, rejectOn) {
  return { type: 'fail', value, msg, rejectOn }
}

// Decides the fate of a bounce from its extracted headers, with no I/O or
// plugin state. Returns a verdict the caller maps to results + next:
//   { type: 'pass' }
//   { type: 'skip', msg, emit?, parseError? }
//   { type: 'fail', value, msg, rejectOn }   // rejectOn is a cfg.reject key
function verify(headers, { algorithm, secret, maxAgeDays, whitelist, rcpt, fromHeader }) {
  const { from, date, messageId, hash } = headers

  if (hash) {
    if (!from || !date || !messageId) {
      return fail('validateBounce', 'missing headers', 'hashValidation')
    }

    const expected = computeHash(algorithm, secret, { from, date, messageId })
    const comparison = compareHash(expected, hash)
    if (!comparison.match) {
      return fail('validateBounce', comparison.msg, 'hashValidation')
    }

    const dateResult = isDateValid(date, maxAgeDays)
    if (!dateResult.valid) {
      return fail('bounceDate', dateResult.msg, 'hashDate')
    }

    return { type: 'pass' }
  }

  if (from && date && messageId) {
    let parsedFrom
    try {
      parsedFrom = addrparser.parseHeader(fromHeader)[0].address
    } catch (err) {
      return { type: 'skip', msg: 'invalid from header', emit: true, parseError: err.message }
    }

    if (isWhitelisted(whitelist, rcpt, parsedFrom)) {
      return { type: 'skip', msg: 'whitelisted' }
    }

    return fail('validateBounce', 'missing validation hash', 'hashValidation')
  }

  return { type: 'skip', msg: 'missing all headers' }
}

const moduleApi = { computeHash, compareHash, isDateValid, isWhitelisted, findBounceHeaders, verify }
export default moduleApi
export { computeHash, compareHash, isDateValid, isWhitelisted, findBounceHeaders, verify }
