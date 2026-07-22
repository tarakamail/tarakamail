import { EventEmitter } from "node:events"
import { iconv, Iconv } from "./encoding"
import config from "@tarakamail/config"
import libqp from "libqp"
import logger from "./logger"
import Header from "./header"
import AttachmentStream from "./attachment-stream"

const bufSiz = config.get('mailparser.bufsize') || 65536
const maxMimeDepth = config.get('mailparser.max_mime_depth') || 100
const camelCase = (name) => name.replace(/(?:^|_)([a-zA-Z0-9])/g, (_match, character) => character.toUpperCase())

// RFC 2046 §5.1.1:
//   delimiter        = "--" boundary [transport-padding] CRLF
//   close-delimiter  = "--" boundary "--" [transport-padding] CRLF
// `--${boundary}` must be followed only by whitespace/CRLF, or by `--`
// (close) followed by whitespace/CRLF. A line like `--abcXYZ` is *not* a
// delimiter even though it shares the prefix `--abc`.
function matchMimeBoundary(line, boundary) {
  if (!boundary) return null
  const prefix = `--${boundary}`
  if (!line.startsWith(prefix)) return null
  const tail = line.slice(prefix.length)
  if (tail.startsWith('--')) {
    return /^[ \t]*\r?\n?$/.test(tail.slice(2)) ? 'close' : null
  }
  return /^[ \t]*\r?\n?$/.test(tail) ? 'open' : null
}

// ── Banner helpers ────────────────────────────────────────────────────────────

function _getHtmlInsertPosition(buf) {
  if (buf.length === 0) return 0

  for (let i = 0, l = buf.length; i < l; i++) {
    if (buf[i] === 60 && buf[i + 1] === 47) {
      // "</"
      if (
        (buf[i + 2] === 98 || buf[i + 2] === 66) && // b B
        (buf[i + 3] === 111 || buf[i + 3] === 79) && // o O
        (buf[i + 4] === 100 || buf[i + 4] === 68) && // d D
        (buf[i + 5] === 121 || buf[i + 5] === 89) && // y Y
        buf[i + 6] === 62
      ) {
        return i // </body>
      }
      if (
        (buf[i + 2] === 104 || buf[i + 2] === 72) && // h H
        (buf[i + 3] === 116 || buf[i + 3] === 84) && // t T
        (buf[i + 4] === 109 || buf[i + 4] === 77) && // m M
        (buf[i + 5] === 108 || buf[i + 5] === 76) && // l L
        buf[i + 6] === 62
      ) {
        return i // </html>
      }
    }
  }
  return buf.length - 1
}

function insertBanner(ct, enc, buf, cd, banners) {
  if (!banners || !/^text\//i.test(ct) || /^attachment/i.test(cd)) return

  const isHtml = /text\/html/i.test(ct)
  const bannerStr = banners[isHtml ? 1 : 0]
  let bannerBuf = null

  try {
    bannerBuf = iconv.encode(bannerStr, enc)
  } catch {
    if (Iconv) {
      try {
        bannerBuf = new Iconv('UTF-8', `${enc}//IGNORE`).convert(bannerStr)
      } catch (iconvErr) {
        logger.logerror(
          `iconv conversion of banner to ${enc} failed: ${iconvErr}`,
        )
      }
    } else {
      logger.logerror(
        `iconv-lite doesn't support encoding '${enc}' for banner conversion`,
      )
    }
  }

  if (!bannerBuf) bannerBuf = Buffer.from(bannerStr)

  const newBuf = Buffer.alloc(
    buf.length + bannerBuf.length + (isHtml ? 7 : 2),
  )

  if (isHtml) {
    let insertPos = _getHtmlInsertPosition(buf)
    buf.copy(newBuf, 0, 0, insertPos)
    newBuf[insertPos++] = 60 // <
    newBuf[insertPos++] = 80 // P
    newBuf[insertPos++] = 62 // >
    bannerBuf.copy(newBuf, insertPos)
    newBuf[bannerBuf.length + insertPos++] = 60 // <
    newBuf[bannerBuf.length + insertPos++] = 47 // /
    newBuf[bannerBuf.length + insertPos++] = 80 // P
    newBuf[bannerBuf.length + insertPos++] = 62 // >
    if (buf.length > insertPos - 7) {
      buf.copy(newBuf, insertPos + bannerBuf.length, insertPos - 7)
    }
  } else {
    buf.copy(newBuf)
    newBuf[buf.length] = 10 // \n
    bannerBuf.copy(newBuf, buf.length + 1)
    newBuf[buf.length + bannerBuf.length + 1] = 10 // \n
  }

  return newBuf
}

// ── Body ─────────────────────────────────────────────────────────────────────

class Body extends EventEmitter {
  // Private internal state
  #boundary = null
  #attachmentStream = null
  #buf = Buffer.alloc(bufSiz)
  #bufFill = 0
  #bodyTextEncoded = Buffer.alloc(bufSiz)
  #bodyTextEncodedPos = 0
  #decodeAccumulator = ''
  #depth = 0

  constructor(header, options, depth = 0) {
    super()
    this.header = header ?? new Header()
    this.headerLines = []
    this.options = options ?? {}
    this.filters = []
    this.bodytext = ''
    this.bodyEncoding = null
    this.ct = null
    this.children = []
    this.state = 'start'
    this.#depth = depth
    // decode_function and decode_qp/decode_7bit are kept non-private to allow
    // the dynamic dispatch pattern `this[`decode_${enc}`]` in parse_start,
    // and reference-equality checks in parse_end.
    this.decodeQp = (line) => libqp.decode(line.toString())
    this.decode7bit = this.decode8bit
    this.decodeFunction = null
  }

  addFilter(filter) {
    this.filters.push(filter)
  }

  setBanner(banners) {
    this.addFilter((ct, enc, buf, cd) =>
      insertBanner(ct, enc, buf, cd, banners),
    )
  }

  parseMore(line) {
    if (!Buffer.isBuffer(line)) line = Buffer.from(line)
    return this[`parse${camelCase(this.state)}`](line)
  }

  parseChild(line) {
    const lineString = line.toString()
    const boundaryKind = matchMimeBoundary(lineString, this.#boundary)

    if (boundaryKind) {
      line = this.children[this.children.length - 1].parseEnd(line)

      if (boundaryKind === 'close') {
        this.state = 'end'
      } else {
        this.emit('mime_boundary', lineString)
        const bod = new Body(new Header(), this.options, this.#depth + 1)
        for (const ln of [
          'attachment_start',
          'attachment_data',
          'attachment_end',
          'mime_boundary',
        ]) {
          for (const cb of this.listeners(ln)) bod.on(ln, cb)
        }
        for (const f of this.filters) bod.addFilter(f)
        this.children.push(bod)
        bod.state = 'headers'
      }
      return line
    }

    return this.children[this.children.length - 1].parseMore(line)
  }

  parseHeaders(line) {
    const lineString = line.toString()

    if (/^\s*$/.test(lineString)) {
      this.header.parse(this.headerLines)
      delete this.headerLines
      this.state = 'start'
    } else {
      this.headerLines.push(lineString)
    }
    return line
  }

  parseStart(line) {
    const ct = this.header.getDecoded('content-type') || 'text/plain'
    let enc = this.header.getDecoded('content-transfer-encoding') || '8bit'
    const cd = this.header.getDecoded('content-disposition') || ''

    enc = enc.toLowerCase().split('\n').pop().trim()
    if (!enc.match(/^base64|quoted-printable|[78]bit$/i)) {
      logger.logwarn(`Invalid CTE on email: ${enc}, using 8bit`)
      enc = '8bit'
    }
    enc = enc.replace(/^quoted-printable$/i, 'qp')

    this.decodeFunction = this[`decode${camelCase(enc)}`]
    if (!this.decodeFunction) {
      logger.logerror(`No decode function found for: ${enc}`)
      this.decodeFunction = this.decode8bit
    }
    this.ct = ct

    const buildRegex = (key) =>
      new RegExp(`${key}\\s*=\\s*"([^"]+)"|${key}\\s*=\\s*"?([^";]+)"?`, 'i')
    const matchKey = (test, key) =>
      test.match(buildRegex(key))?.filter((item) => item)

    let match
    if (/^(?:text|message)\//i.test(ct) && !/^attachment/i.test(cd)) {
      this.state = 'body'
    } else if (/^multipart\//i.test(ct)) {
      match = matchKey(ct, 'boundary')
      this.#boundary = match ? match[1].trim() : ''
      if (!this.#boundary) {
        logger.logwarn(`Multipart message without boundary: ${ct}`)
        this.state = 'body'
      } else {
        this.state = 'multipart_preamble'
      }
    } else {
      match = matchKey(cd, 'name') ?? matchKey(ct, 'name')
      const filename = match ? match[1] : ''
      this.#attachmentStream = new AttachmentStream(this.header)
      this.emit('attachment_start', ct, filename, this, this.#attachmentStream)
      this.#bufFill = 0
      this.state = 'attachment'
    }

    return this[`parse${camelCase(this.state)}`](line)
  }

  _emptyFilter(ct, enc, cd) {
    let newBuf = Buffer.from('')
    for (const filter of this.filters) {
      newBuf = filter(ct, enc, newBuf, cd) ?? newBuf
    }
    return newBuf
  }

  _emitBufFill() {
    if (this.#bufFill > 0) {
      const toEmit = Buffer.alloc(this.#bufFill)
      this.#buf.copy(toEmit, 0, 0, this.#bufFill)
      this.#attachmentStream.emitData(toEmit)
      this.#bufFill = 0
    }
  }

  forceEnd() {
    if (this.state === 'attachment') {
      this._emitBufFill()
      this.#attachmentStream.emitEnd(true)
    }
  }

  parseEnd(line) {
    if (!line) line = Buffer.from('')

    if (this.state === 'attachment') {
      this._emitBufFill()
      this.#attachmentStream.emitEnd()
    }

    const ct = this.header.getDecoded('content-type') || 'text/plain'
    let enc = 'UTF-8'
    const matches = /\bcharset\s*=\s*(?:"|3D|')?([\w_-]*)(?:"|3D|')?/.exec(ct)
    if (matches) {
      const preEnc = matches[1].trim()
      if (preEnc.length > 0) enc = preEnc
    }
    this.bodyEncoding = enc

    const cd = this.header.getDecoded('content-disposition') || ''
    if (!this.#bodyTextEncodedPos) {
      return Buffer.concat([
        this._emptyFilter(ct, enc, cd) ?? Buffer.from(''),
        line,
      ])
    }
    if (this.bodytext.length !== 0) return line

    let buf = this.decodeFunction(
      this.#bodyTextEncoded.slice(0, this.#bodyTextEncodedPos),
    )

    if (this.filters.length) {
      let newBuf = buf
      for (const filter of this.filters) {
        newBuf = filter(ct, enc, newBuf, cd) ?? newBuf
      }

      if (this.decodeFunction === this.decodeQp) {
        line = Buffer.from(`${libqp.wrap(libqp.encode(newBuf))}\n${line}`)
      } else if (this.decodeFunction === this.decodeBase64) {
        line = Buffer.from(
          newBuf.toString('base64').replace(/(.{1,76})/g, '$1\n') + line,
        )
      } else {
        line = Buffer.concat([newBuf, line])
      }

      buf = newBuf
    }

    this.#tryIconv(buf, enc)
    return line
  }

  #tryIconv(buf, enc) {
    if (/UTF-?8/i.test(enc)) {
      this.bodytext = buf.toString()
      return
    }
    try {
      this.bodytext = iconv.decode(buf, enc)
    } catch {
      if (Iconv) {
        try {
          this.bodytext = new Iconv(enc, 'UTF-8//TRANSLIT//IGNORE')
            .convert(buf)
            .toString()
          return
        } catch (iconvErr) {
          logger.logwarn(
            `iconv conversion from ${enc} to UTF-8 failed: ${iconvErr.message}`,
          )
        }
      } else {
        logger.logwarn(
          `iconv-lite doesn't support encoding '${enc}'. Install iconv for rare encoding support: npm install iconv`,
        )
      }
      this.bodyEncoding = `broken//${enc}`
      this.bodytext = buf.toString()
    }
  }

  parseBody(line) {
    if (!Buffer.isBuffer(line)) line = Buffer.from(line)

    if (this.#bodyTextEncodedPos + line.length > this.#bodyTextEncoded.length) {
      let newSize = this.#bodyTextEncoded.length * 2
      while (this.#bodyTextEncodedPos + line.length > newSize) newSize *= 2
      const newBuf = Buffer.alloc(newSize)
      this.#bodyTextEncoded.copy(newBuf, 0, 0, this.#bodyTextEncodedPos)
      this.#bodyTextEncoded = newBuf
    }

    line.copy(this.#bodyTextEncoded, this.#bodyTextEncodedPos)
    this.#bodyTextEncodedPos += line.length

    if (this.filters.length) return ''
    return line
  }

  parseMultipartPreamble(line) {
    if (!this.#boundary) return line
    const lineString = line.toString()

    if (matchMimeBoundary(lineString, this.#boundary) === 'open') {
      this.emit('mime_boundary', lineString)
      const depthCap = this.options?.maxMimeDepth ?? maxMimeDepth
      if (this.#depth >= depthCap) {
        logger.logerror(`Max MIME depth exceeded: ${this.#depth}`)
        this.state = 'end'
        return line
      }
      const bod = new Body(new Header(), this.options, this.#depth + 1)
      for (const ln of ['attachment_start', 'mime_boundary']) {
        for (const cb of this.listeners(ln)) bod.on(ln, cb)
      }
      for (const f of this.filters) bod.addFilter(f)
      this.children.push(bod)
      bod.state = 'headers'
      this.state = 'child'
    }

    return line
  }

  parseAttachment(line) {
    const lineString = line.toString()

    const boundaryKind = matchMimeBoundary(lineString, this.#boundary)
    if (boundaryKind) {
      if (boundaryKind === 'open') this.state = 'headers'
      return line
    }

    const buf = this.decodeFunction(line)
    if (buf.length + this.#bufFill > bufSiz) {
      const toEmit = Buffer.alloc(this.#bufFill)
      this.#buf.copy(toEmit, 0, 0, this.#bufFill)
      this.#attachmentStream.emitData(toEmit)
      if (buf.length > bufSiz) {
        this.#attachmentStream.emitData(buf)
        this.#bufFill = 0
      } else {
        buf.copy(this.#buf)
        this.#bufFill = buf.length
      }
    } else {
      buf.copy(this.#buf, this.#bufFill)
      this.#bufFill += buf.length
    }
    return line
  }

  decodeBase64(line) {
    let toProcess =
      this.#decodeAccumulator + line.toString().trim().replace(/[\s]+/g, '')

    const emitLength = toProcess.length - (toProcess.length % 4)

    if (emitLength > 0) {
      this.#decodeAccumulator = toProcess.substring(emitLength)
      return Buffer.from(toProcess.substring(0, emitLength), 'base64')
    }

    this.#decodeAccumulator = ''
    while (toProcess.length > 0 && toProcess.length < 4) toProcess += '='
    return Buffer.from(toProcess, 'base64')
  }

  decode8bit(line) {
    return Buffer.from(line, 'binary')
  }
}

const api = Body

export default api
