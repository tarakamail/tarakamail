import { Stream } from 'node:stream'

import utils from '@tarakamail/core/utils'

import DKIMObject from './dkim-object'

class Buf {
  constructor() {
    this.bar = []
    this.blen = 0
  }

  pop(buf = Buffer.from('')) {
    if (!this.bar.length) return buf
    if (buf.length) {
      this.bar.push(buf)
      this.blen += buf.length
    }
    const nb = Buffer.concat(this.bar, this.blen)
    this.bar = []
    this.blen = 0
    return nb
  }

  push(buf) {
    if (buf.length) {
      this.bar.push(buf)
      this.blen += buf.length
    }
  }
}

class DKIMVerifyStream extends Stream {
  constructor(opts, cb) {
    super()
    this.runCb = false
    this.cb = (err, result, results) => {
      if (!this.runCb) {
        this.runCb = true
        return cb(err, result, results)
      }
    }
    this._inBody = false
    this._noSignaturesFound = false
    this.buffer = new Buf()
    this.headers = []
    this.headerIdx = {}
    this.dkimObjects = []
    this.results = []
    this.result = 'none'
    this.pending = 0
    this.writable = true
    this.opts = opts
    this.headerSize = 0
    this.maxHeaderSize = Number(opts.maxHeaderSize) || 1024 * 1024 // Default 1MB
  }

  debug(str) {
    console.debug(str)
  }

  // Result callback handed to each DKIMObject. Aggregates per-signature
  // results and fires the stream callback once all are in.
  #onSignatureResult(err, result) {
    this.pending--
    if (result) {
      const results = {
        identity: result.identity,
        domain: result.domain,
        selector: result.selector,
        result: result.result,
      }
      if (err) {
        results.error = err.message
        if (this.opts.sigerrorLogLevel)
          results.emitLogLevel = this.opts.sigerrorLogLevel
      }
      this.results.push(results)

      // Set the overall result using priority order: earlier entries win.
      // RFC 6376 §6.1: take the most favorable result across all signatures.
      const rr = ['pass', 'tempfail', 'fail', 'invalid', 'none']
      const currentIdx = rr.indexOf(this.result)
      const newIdx = rr.indexOf(result.result)
      if (newIdx < currentIdx) {
        this.result = result.result
      }
    }

    this.debug(JSON.stringify(result))

    if (this.pending === 0 && this.cb) {
      return process.nextTick(() => {
        this.cb(null, this.result, this.results)
      })
    }
  }

  // Build header_idx (lower-cased header name → [raw header, ...]) from the
  // accumulated header lines.
  #indexHeaders() {
    for (const header of this.headers) {
      const match = /^([^: ]+):\s*((:?.|[\r\n])*)/.exec(header)
      if (!match) continue
      const headerName = match[1]
      if (!headerName) continue
      const hn = headerName.toLowerCase()
      if (!this.headerIdx[hn]) this.headerIdx[hn] = []
      this.headerIdx[hn].push(header)
    }
  }

  #createDkimObjects() {
    const dkimHeaders = this.headerIdx['dkim-signature']
    this.debug(`Found ${dkimHeaders.length} DKIM signatures`)
    this.pending = dkimHeaders.length
    for (const dkimHeader of dkimHeaders) {
      this.dkimObjects.push(
        new DKIMObject(
          dkimHeader,
          this.headerIdx,
          (err, result) => this.#onSignatureResult(err, result),
          this.opts,
        ),
      )
    }
  }

  #accumulateHeaderLine(line) {
    if (line[0] === 0x20 || line[0] === 0x09) {
      // Header continuation
      this.headers[this.headers.length - 1] += line.toString('utf-8')
    } else {
      this.headers.push(line.toString('utf-8'))
    }
  }

  handleBuf(buf) {
    // Abort any further processing if the headers
    // did not contain any DKIM-Signature fields.
    if (this._inBody && this._noSignaturesFound) {
      return true
    }
    let once = false
    if (buf === null) {
      once = true
      buf = this.buffer.pop()
      if (buf && buf[buf.length - 2] === 0x0d && buf[buf.length - 1] === 0x0a) {
        return true
      }
      buf = Buffer.concat([buf, Buffer.from('\r\n\r\n')])
    } else {
      buf = this.buffer.pop(buf)
    }

    // Process input buffer into lines
    let offset = 0
    while ((offset = utils.indexOfLF(buf)) !== -1) {
      let line = buf.slice(0, offset + 1)
      if (buf.length > offset) {
        buf = buf.slice(offset + 1)
      }

      // Check for LF line endings and convert to CRLF if necessary
      if (line[line.length - 2] !== 0x0d) {
        line = Buffer.concat(
          [line.slice(0, line.length - 1), Buffer.from('\r\n')],
          line.length + 1,
        )
      }

      // End-of-headers marker (a bare CRLF)
      if (
        line.length === 2 &&
        line[0] === 0x0d &&
        line[1] === 0x0a &&
        !this._inBody
      ) {
        this._inBody = true
        this.#indexHeaders()
        if (!this.headerIdx['dkim-signature']) {
          this._noSignaturesFound = true
          return process.nextTick(() => {
            this.cb(null, this.result, this.results)
          })
        }
        this.#createDkimObjects()
        if (this.pending === 0) {
          process.nextTick(() => {
            if (this.cb) this.cb(new Error('no signatures found'))
          })
        }
        continue // while()
      }

      if (!this._inBody) {
        // Parse headers
        this.headerSize += line.length
        if (this.headerSize > this.maxHeaderSize) {
          return this.cb(new Error('maximum header size exceeded'))
        }
        this.#accumulateHeaderLine(line)
      } else {
        for (const dkimObject of this.dkimObjects) {
          dkimObject.addBodyLine(line)
        }
      }
      if (once) {
        break
      }
    }

    this.buffer.push(buf)
    return true
  }

  write(buf) {
    return this.handleBuf(buf)
  }

  end(buf) {
    this.handleBuf(buf ?? null)
    for (const dkimObject of this.dkimObjects) {
      dkimObject.end()
    }
    if (this.pending === 0 && !this._noSignaturesFound) {
      process.nextTick(() => {
        this.cb(null, this.result, this.results)
      })
    }
  }
}

export default DKIMVerifyStream
