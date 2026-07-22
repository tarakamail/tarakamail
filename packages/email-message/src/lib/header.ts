import { parseHeader } from "@tarakamail/email-address"
import { tryConvert } from "./encoding"
import { tokenize } from "./rfc2231"
import { decode as decode2047 } from "./rfc2047"
import libmime from "libmime"
import libqp from "libqp"
import logger from "./logger"

/* eslint no-control-regex: 0 */

function _decodeWord(charset, encoding, text) {
  let data
  switch (encoding.toUpperCase()) {
    case 'Q':
      data = libqp.decode(text.replace(/_/g, ' '))
      break
    case 'B':
      data = Buffer.from(text, 'base64')
      break
  }
  if (!/UTF-?8/i.test(charset)) return tryConvert(data, charset)
  return data.toString()
}

function _parseRfc2231(params, str) {
  // Fast-path: an RFC 2231 parameter always contains both `*` and `=`; skip the
  // scan for the common header (Subject, From, ...) that has neither.
  if (str.indexOf('*') === -1 || str.indexOf('=') === -1) return

  for (const { attribute, section, value: raw } of tokenize(str)) {
    let value = raw

    const langMatch = /^(.*?)'(.*?)'(.*)/.exec(value)
    if (langMatch) {
      if (attribute === params.curKey && langMatch[2] !== params.curLang) {
        continue
      }
      params.curEnc = langMatch[1]
      params.curLang = langMatch[2]
      value = langMatch[3]
    } else if (attribute !== params.curKey) {
      params.curLang = ''
      params.curEnc = ''
    }

    params.curKey = attribute
    params.keys[attribute] = ''
    params.kv[`${attribute}*${section}`] = value
  }
}

function _decodeRfc2231(params, str) {
  _parseRfc2231(params, str)

  for (const key in params.keys) {
    str += ` ${key}="`
    /* eslint no-constant-condition: 0 */
    let merged = ''
    for (let i = 0; true; i++) {
      const _val = params.kv[`${key}*${i}`]
      if (_val === undefined) break
      merged += _val
    }

    try {
      merged = decodeURIComponent(merged)
    } catch {
      logger.logerror(`Decode header failed: ${key}: ${merged}`)
    }

    if (params.curEnc) {
      merged = tryConvert(Buffer.from(merged, 'utf8'), params.curEnc)
    }

    str += `${merged}";`
  }

  return str
}

// An RFC 2822 email header parser
class Header {
  constructor() {
    this.headers = Object.create(null)
    this.headersDecoded = Object.create(null)
    this.headerList = []
  }

  parse(lines) {
    for (const line of lines) {
      if (/^[ \t]/.test(line)) {
        this.headerList[this.headerList.length - 1] += line
      } else {
        this.headerList.push(line)
      }
    }

    for (const header of this.headerList) {
      const match = header.match(/^([^\s:]*):\s*([\s\S]*)$/)
      if (match) {
        this._addHeader(match[1].toLowerCase(), match[2], 'push')
      } else {
        logger.lognotice(`Header did not look right: ${header}`)
      }
    }

    for (const key of Object.keys(this.headers)) {
      for (const val of this.headers[key]) {
        this._addHeaderDecode(key, val, 'push')
      }
    }
  }

  decodeHeader(val) {
    val = val.replace(/\r?\n/g, '')

    const rfc2231Params = {
      kv: {},
      keys: {},
      curKey: '',
      curEnc: '',
      curLang: '',
    }

    val = _decodeRfc2231(rfc2231Params, val)

    if (!/^[\x00-\x7f]*$/.test(val)) {
      const matches = /\bcharset\s*=\s*["']?([\w_-]*)/.exec(
        this.get('content-type'),
      )
      if (matches && !/UTF-?8/i.test(matches[1])) {
        val = tryConvert(Buffer.from(val, 'binary'), matches[1])
      }
    }

    if (!/=\?/.test(val)) return val

    return decode2047(val, _decodeWord)
  }

  get(key) {
    return (this.headers[key.toLowerCase()] ?? []).join('\n')
  }

  getAll(key) {
    return Object.freeze([...(this.headers[key.toLowerCase()] ?? [])])
  }

  getDecoded(key) {
    return (this.headersDecoded[key.toLowerCase()] ?? []).join('\n')
  }

  // Convenience accessor for address-valued headers (From, To, Cc, Reply-To,
  // etc.). Returns the parsed `(Address | Group)[]` from @tarakamail/email-address;
  // empty array if the header is missing. Throws on malformed input — call
  // with try/catch when you can't trust the source.
  getAddresses(key) {
    const val = this.getDecoded(key)
    if (!val) return []
    return parseHeader(val)
  }

  remove(key) {
    key = key.toLowerCase()
    delete this.headers[key]
    delete this.headersDecoded[key]
    this._removeMore(key)
  }

  _removeMore(key) {
    const keyLen = key.length
    for (let i = 0, l = this.headerList.length; i < l; i++) {
      if (
        this.headerList[i].substring(0, keyLen + 1).toLowerCase() ===
        `${key}:`
      ) {
        this.headerList.splice(i, 1)
        return this._removeMore(key)
      }
    }
  }

  add(key, value) {
    if (!key) key = 'X-Haraka-Blank'
    value = trimNewlines(value)
    if (/[^\x00-\x7f]/.test(value)) value = libmime.encodeWords(value, 'Q')
    this._addHeader(key.toLowerCase(), value, 'unshift')
    this._addHeaderDecode(key.toLowerCase(), value, 'unshift')
    this.headerList.unshift(`${key}: ${value}\n`)
  }

  addEnd(key, value) {
    if (!key) key = 'X-Haraka-Blank'
    value = trimNewlines(value)
    if (/[^\x00-\x7f]/.test(value)) value = libmime.encodeWords(value, 'Q')
    this._addHeader(key.toLowerCase(), value, 'push')
    this._addHeaderDecode(key.toLowerCase(), value, 'push')
    this.headerList.push(`${key}: ${value}\n`)
  }

  _addHeader(key, value, method) {
    if (['__proto__', 'constructor', 'prototype'].includes(key)) return
    this.headers[key] ??= []
    this.headers[key][method](value)
  }

  _addHeaderDecode(key, value, method) {
    if (['__proto__', 'constructor', 'prototype'].includes(key)) return
    this.headersDecoded[key] ??= []
    this.headersDecoded[key][method](this.decodeHeader(value))
  }

  lines() {
    return Object.freeze([...this.headerList])
  }

  toString() {
    return this.headerList.join('\n')
  }
}

function trimNewlines(value) {
  // 4B ops/sec vs regex at 1.4M ops/sec
  while (value.length > 0) {
    if (value.endsWith('\n')) {
      if (value.endsWith('\r\n')) {
        value = value.slice(0, -2)
      } else {
        value = value.slice(0, -1)
      }
    } else {
      break // Stop at a stray \r or any other character
    }
  }
  return value
}

const api = Header

export default api
