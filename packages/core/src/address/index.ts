// ESM entry point — canonical source for this module. The CJS mirror at
// `./index.cjs` is auto-generated from this file (and every file under
// `lib/`) by scripts/build-cjs.js and refreshed by the pre-commit hook
// in .githooks/pre-commit, so do not edit index.cjs by hand.
//
// This file is intentionally thin: it re-exports the building blocks
// from `./` and wraps the parser entry points with their
// public-API defaults. All actual parsing logic lives in:
//
//   ./cursor.js     shared regex constants + Cursor + parseError
//   ./literals.js   address-literal parsing (IPv4 / IPv6 / IDN)
//   ./envelope.js   RFC-5321 envelope grammar
//   ./header.js     RFC-5322 header grammar
//   ./address.js    Address + Group classes (+ format helpers)
//   ./validator.js  plain-address validator for web forms
//   ./name-utils.js personal-name helpers (nameCase, extractName, …)

import { Address, Group } from './address'
import { parseHeaderString } from './header'
import { parseAddress, isValid } from './validator'
import { extractName, isAllLower, isAllUpper, nameCase } from './name-utils'
// SUNSET 2027: opt-in legacy-contract wrapper — see lib/legacy.js.
import { asLegacy, unwrapLegacy } from './legacy'

// RFC-5321 single envelope address.
function parseEnvelope(input, opts) {
  return new Address(input, opts)
}

// RFC-5322 header-value: a single Address, a list, or a group (mixed
// `Address` and `Group` instances in document order).
function parseHeader(input, opts) {
  const defaults = { allowAtInDisplayName: true, allowCommaInDisplayName: false }
  const resolved = typeof opts === 'string' ? { startAt: opts } : opts || {}
  return parseHeaderString(input, { ...defaults, ...resolved })
}

function parseFrom(input) {
  return parseHeader(input, { startAt: 'from' })
}

function parseSender(input) {
  return parseHeader(input, { startAt: 'sender' })[0]
}

function parseReplyTo(input) {
  return parseHeader(input, { startAt: 'reply-to' })
}

// SUNSET 2027: `parse` is the address-rfc2822 spelling of `parseHeader`.
// Kept so not-yet-migrated callers (`addrparser.parse(headerValue)`)
// keep working. Remove in 2027 once consumers use `parseHeader`.
const parse = parseHeader

export {
  Address,
  Group,
  parseEnvelope,
  parseHeader,
  parse,
  parseFrom,
  parseSender,
  parseReplyTo,
  parseAddress,
  isValid,
  extractName,
  isAllLower,
  isAllUpper,
  nameCase,
  asLegacy,
  unwrapLegacy,
}
export default {
  Address,
  Group,
  parseEnvelope,
  parseHeader,
  parse,
  parseFrom,
  parseSender,
  parseReplyTo,
  parseAddress,
  isValid,
  extractName,
  isAllLower,
  isAllUpper,
  nameCase,
  asLegacy,
  unwrapLegacy,
}
