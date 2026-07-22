import { Stream } from 'node:stream'

import crypto from 'node:crypto'

import utils from '@tarakamail/core/utils'

class DKIMSignStream extends Stream {
  constructor(props, header, done) {
    super()

    this.selector = props.selector

    // fix issue #2668 renaming reserved kw/property of 'domain' to 'domain_name'
    this.domainName = props.domain
    this.privateKey = props.privateKey
    this.headersToSign = props.headers
    this.header = header
    this.endCallback = done
    this.writable = true
    this.foundEoh = false
    this.buffer = { ar: [], len: 0 }
    this.hash = crypto.createHash('SHA256')
    this.lineBuffer = { ar: [], len: 0 }
    this.signer = crypto.createSign('RSA-SHA256')
    this.bodyFound = false
    this.bodyCanon = props.bodyCanon || 'simple'
  }

  static canonicalizeBodyRelaxed(bufin) {
    const tmp = []
    const len = bufin.length
    let lastChunkIdx = 0
    let idxWsp = 0
    let inWsp = false

    for (let idx = 0; idx < len; idx++) {
      const char = bufin[idx]
      if (char === 9 || char === 32) {
        // inside WSP
        if (!inWsp) {
          // WSP started
          inWsp = true
          idxWsp = idx
        }
      } else if (char === 13 || char === 10) {
        // CR?LF
        if (inWsp) {
          // just after WSP
          tmp.push(bufin.slice(lastChunkIdx, idxWsp))
        } else {
          // just after regular char
          tmp.push(bufin.slice(lastChunkIdx, idx))
        }
        break
      } else if (inWsp) {
        // regular char after WSP
        inWsp = false
        tmp.push(bufin.slice(lastChunkIdx, idxWsp))
        tmp.push(Buffer.from(' '))
        lastChunkIdx = idx
      }
    }

    tmp.push(Buffer.from([13, 10]))

    return Buffer.concat(tmp)
  }

  write(buf) {
    /*
     ** BODY
     */

    // Merge in any partial data from last iteration
    if (this.buffer.ar.length) {
      this.buffer.ar.push(buf)
      this.buffer.len += buf.length
      const nb = Buffer.concat(this.buffer.ar, this.buffer.len)
      buf = nb
      this.buffer = { ar: [], len: 0 }
    }
    // Process input buffer into lines
    let offset = 0
    while ((offset = utils.indexOfLF(buf)) !== -1) {
      let line = buf.slice(0, offset + 1)
      if (buf.length > offset) {
        buf = buf.slice(offset + 1)
      }

      if (this.bodyCanon === 'relaxed') {
        line = DKIMSignStream.canonicalizeBodyRelaxed(line)
      }

      // Look for CRLF
      if (line.length === 2 && line[0] === 0x0d && line[1] === 0x0a) {
        // Look for end of headers marker
        if (!this.foundEoh) {
          this.foundEoh = true
        } else {
          // Store any empty lines so that we can discard
          // any trailing CRLFs at the end of the message
          this.lineBuffer.ar.push(line)
          this.lineBuffer.len += line.length
        }
      } else {
        if (!this.foundEoh) continue // Skip headers
        this.#hashBodyLine(line)
      }
    }
    if (buf.length) {
      // We have partial data...
      this.buffer.ar.push(buf)
      this.buffer.len += buf.length
    }
  }

  #hashBodyLine(line) {
    if (this.lineBuffer.ar.length) {
      // We need to process the buffered CRLFs
      const lb = Buffer.concat(this.lineBuffer.ar, this.lineBuffer.len)
      this.lineBuffer = { ar: [], len: 0 }
      this.hash.update(lb)
    }
    this.hash.update(line)
    this.bodyFound = true
  }

  // Flush any leftover partial body data, apply the empty-body rule, and
  // return the base64 body hash.
  #finalizeBodyHash() {
    // Add trailing CRLF if we have data left over
    if (this.buffer.ar.length) {
      let le = Buffer.concat(this.buffer.ar, this.buffer.len)
      if (le[le.length - 1] !== 0x0a) {
        le = Buffer.concat([le, Buffer.from('\r\n')])
      }
      if (this.bodyCanon === 'relaxed') {
        le = DKIMSignStream.canonicalizeBodyRelaxed(le)
      }
      this.hash.update(le)
      this.buffer = { ar: [], len: 0 }
    }

    if (!this.bodyFound) {
      this.hash.update(Buffer.from('\r\n'))
    }

    return this.hash.digest('base64')
  }

  // Feed the relaxed-canonicalized signed headers into the signer and
  // return the list of header names that were present, with one entry per
  // signed instance.
  //
  // RFC 6376 §5.4.2: when a header name occurs more than once, the signer
  // MUST sign instances bottom-to-top and list the name once per instance
  // in h=. `get_all()` returns instances in insertion (top-to-bottom)
  // order, so we iterate in reverse.
  #signHeaders() {
    const headers = []
    for (const element of this.headersToSign) {
      const instances = this.header.getAll(element)
      for (let i = instances.length - 1; i >= 0; i--) {
        let head = instances[i]
        if (!head) continue
        head = head.replace(/\r?\n/gm, '')
        head = head.replace(/\s+/gm, ' ')
        head = head.replace(/\s+$/gm, '')
        this.signer.update(`${element.toLowerCase()}:${head}\r\n`)
        headers.push(element)
      }
    }
    return headers
  }

  #assembleHeader(bodyhash, headers) {
    let dkimHeader = `v=1; a=rsa-sha256; c=relaxed/${this.bodyCanon}; d=${this.domainName}; s=${this.selector}; h=${headers.join(':')}; bh=${bodyhash}; b=`
    this.signer.update(`dkim-signature:${dkimHeader}`)
    const signature = this.signer.sign(this.privateKey, 'base64')
    dkimHeader = `v=1; a=rsa-sha256; c=relaxed/${this.bodyCanon};\r\n\td=${this.domainName}; s=${this.selector};\r\n\th=${headers.join(':')};\r\n\tbh=${bodyhash};\r\n\tb=`
    dkimHeader += signature.slice(0, 74)
    for (let i = 74; i < signature.length; i += 76) {
      dkimHeader += `\r\n\t${signature.slice(i, i + 76)}`
    }
    return dkimHeader
  }

  end(buf) {
    this.writable = false

    const bodyhash = this.#finalizeBodyHash()
    const headers = this.#signHeaders()
    const dkimHeader = this.#assembleHeader(bodyhash, headers)

    if (this.endCallback) this.endCallback(null, dkimHeader)
    this.endCallback = null
  }

  destroy() {
    this.writable = false
    // Stream destroyed before the callback ran
    if (this.endCallback) {
      this.endCallback(new Error('Stream destroyed'))
    }
  }
}

export default DKIMSignStream
