const api = {}

// RFC 1869 command parser
//
// 6.  MAIL FROM and RCPT TO Parameters
//
//   esmtp-cmd        ::= inner-esmtp-cmd [SP esmtp-parameters] CR LF
//   esmtp-parameters ::= esmtp-parameter *(SP esmtp-parameter)
//   esmtp-parameter  ::= esmtp-keyword ["=" esmtp-value]
//   esmtp-keyword    ::= (ALPHA / DIGIT) *(ALPHA / DIGIT / "-")
//   esmtp-value      ::= 1*<any CHAR excluding "=", SP, and all
//                           control characters (US ASCII 0-31 inclusive)>
//   inner-esmtp-cmd  ::= ("MAIL FROM:" reverse-path) /
//                        ("RCPT TO:" forward-path)

/* eslint no-control-regex: 0 */
// Anchored at end. `\S+` (instead of `.*`) avoids the polynomial backtracking
const tailTokenRe = /\s(\S+)$/
const paramFormRe = /^[A-Za-z0-9][A-Za-z0-9-]*(?:=[^= \x00-\x1f]+)?$/

// Prefix matchers are anchored at start. Without `^`, a misrouted call like
// parse('mail', 'TO:<addr>') would silently no-op the replace and pass the
// `TO:<addr>` through as if it were the address.
const mailPrefixRe = /^from:\s*/i
const mailPrefixStrictRe = /^from:/i
const rcptPrefixRe = /^to:\s*/i
const rcptPrefixStrictRe = /^to:/i

api.parse = (type, line, strict) => {
  let params = []
  line = String(line).trimEnd()

  const prefixRe =
    type === 'mail'
      ? strict
        ? mailPrefixStrictRe
        : mailPrefixRe
      : strict
        ? rcptPrefixStrictRe
        : rcptPrefixRe
  if (!prefixRe.test(line)) {
    const expected = type === 'mail' ? 'FROM:' : 'TO:'
    throw new Error(
      `Invalid format of ${type} command: missing ${expected} prefix`,
    )
  }
  line = line.replace(prefixRe, '')

  // Peel one trailing keyword[=value] token at a time. Each iteration is
  // linear in `line.length`; total is O(N * length), N = number of params.
  while (true) {
    const m = tailTokenRe.exec(line)
    if (!m) break
    if (!paramFormRe.test(m[1])) break
    params.push(m[1])
    line = line.slice(0, m.index).trimEnd()
  }

  params = params.reverse()

  // The above will "fail" (i.e. all of the line in params) on
  // some addresses without <> like
  //   MAIL FROM: user=name@example.net
  // or RCPT TO: postmaster
  if (line.length) {
    // A bracketed <...> is the address; whitespace in a non-bracketed
    // leftover is unpeelable parameter junk.
    if (/\s/.test(line) && !/^<.*>$/.test(line)) {
      throw new Error(`Syntax error in parameters ("${line}")`)
    }
    params.unshift(line)
  }

  line = params.shift() || ''
  if (strict && !line.match(/^<.*>$/)) {
    throw new Error(`Invalid format of ${type} command: ${line}`)
  }

  // Address grammar is the caller's parser's job, not ours.
  if (type === 'mail') {
    if (!line.length) return ['<>'] // 'MAIL FROM:' --> 'MAIL FROM:<>'
  } else if (line.match(/@/) && !line.match(/^<.*>$/)) {
    line = `<${line}>`
  }

  params.unshift(line)
  return params
}

export default api
export const parse = api.parse
