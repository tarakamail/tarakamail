import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'

import crypto from 'node:crypto'
import dns from 'node:dns'


function md5(str = '') {
  return crypto.createHash('md5').update(str).digest('hex')
}

class DKIMObject {
  constructor(header, headerIdx, cb, opts) {
    this.cb = cb
    this.sig = header
    this.sigMd5 = md5(header)
    this.runCb = false
    this.headerIdx = structuredClone(headerIdx)
    this.timeout = opts.timeout || 30
    this.allowedTimeSkew = opts.allowedTimeSkew
    this.fields = {}
    this.headercanon = this.bodycanon = 'simple'
    this.signedHeaders = []
    this.identity = 'unknown'
    this.lineBuffer = []
    this.bodyFound = false
    this.dnsFields = {
      v: 'DKIM1',
      k: 'rsa',
      g: '*',
    }

    // Each step calls this.result() on the first problem (which sets
    // run_cb); bail out of the constructor as soon as that happens.
    for (const step of [
      () => this.#parseTagList(header),
      () => this.#validateVersion(),
      () => this.#initAlgorithm(),
      () => this.#validateSignaturePresence(),
      () => this.#parseCanon(),
      () => this.#validateDomainAndHeaders(),
      () => this.#validateIdentity(),
      () => this.#validateQuery(),
      () => this.#validateTimestamps(),
    ]) {
      step()
      if (this.runCb) return
    }

    this.debug(`${this.identity}: DKIM fields validated OK`)
    this.debug(
      `${this.identity}: a=${this.fields.a} c=${this.headercanon}/${this.bodycanon} h=${this.signedHeaders}`,
    )
  }

  #parseTagList(header) {
    const [, , dkimSignature] = /^([^:]+):\s*((?:.|[\r\n])*)$/.exec(header)
    const sig = dkimSignature.trim().replace(/\s+/g, '')
    for (const keyElement of sig.split(';')) {
      const key = keyElement.trim()
      if (!key) continue // skip empty keys
      const [, keyName, keyValue] =
        /^([^= ]+)=((?:.|[\r\n])+)$/.exec(key) || []
      if (keyName) {
        this.fields[keyName] = keyValue
      } else {
        return this.result('header parse error', 'invalid')
      }
    }
  }

  #validateVersion() {
    if (this.fields.v) {
      if (this.fields.v !== '1') {
        return this.result('incompatible version', 'invalid')
      }
    } else {
      return this.result('missing version', 'invalid')
    }

    if (this.fields.l) {
      return this.result('length tag is unsupported', 'invalid')
    }
  }

  #initAlgorithm() {
    if (!this.fields.a) {
      return this.result('missing algorithm', 'invalid')
    }
    switch (this.fields.a) {
      case 'rsa-sha1':
        // RFC 8301 §3.2: verifiers MUST NOT treat messages with rsa-sha1
        // as having a valid author signature.
        return this.result('rsa-sha1 is insecure and not supported', 'invalid')
      case 'rsa-sha256':
        this.bh = crypto.createHash('SHA256')
        this.verifier = crypto.createVerify('RSA-SHA256')
        break
      case 'ed25519-sha256':
        this.bh = crypto.createHash('SHA256')
        // Ed25519 doesn't use the same Verify interface in Node as RSA so
        // use crypto.verify later. To keep it consistent, buffer the
        // canonicalized headers for Ed25519.
        this.isEd25519 = true
        this.headerData = Buffer.alloc(0)
        break
      default:
        this.debug(`Invalid algorithm: ${this.fields.a}`)
        return this.result('invalid algorithm', 'invalid')
    }
  }

  #validateSignaturePresence() {
    if (!this.fields.b) return this.result('signature missing', 'invalid')
    if (!this.fields.bh) return this.result('body hash missing', 'invalid')
  }

  #parseCanon() {
    if (this.fields.c) {
      const c = this.fields.c.split('/')
      if (c[0]) this.headercanon = c[0]
      if (c[1]) this.bodycanon = c[1]
    }
  }

  #validateDomainAndHeaders() {
    if (!this.fields.d) return this.result('domain missing', 'invalid')

    if (!this.fields.h) {
      return this.result('signed headers missing', 'invalid')
    }
    for (const h of this.fields.h.split(':')) {
      this.signedHeaders.push(h.trim().toLowerCase())
    }
    if (!this.signedHeaders.includes('from')) {
      return this.result('from field not signed', 'invalid')
    }
  }

  #validateIdentity() {
    if (this.fields.i) {
      // Make sure that this is a sub-domain of the 'd' field
      const { i, d } = this.fields
      const domOffset = i.length - d.length
      const prevChar = domOffset > 0 ? i[domOffset - 1] : ''
      if (
        i.slice(domOffset).toLowerCase() !== d.toLowerCase() ||
        (prevChar !== '' && prevChar !== '@' && prevChar !== '.')
      ) {
        return this.result('i/d selector domain mismatch', 'invalid')
      }
    } else {
      this.fields.i = `@${this.fields.d}`
    }
    this.identity = this.fields.i
  }

  #validateQuery() {
    if (this.fields.q && this.fields.q !== 'dns/txt') {
      return this.result('unknown query method', 'invalid')
    }
  }

  #validateTimestamps() {
    const now = Date.now() / 1000
    if (this.fields.t) {
      const sigTimestamp = parseInt(this.fields.t, 10)
      if (
        sigTimestamp >
        (this.allowedTimeSkew
          ? now + parseInt(this.allowedTimeSkew, 10)
          : now)
      ) {
        return this.result(
          'creation date is invalid or in the future',
          'invalid',
        )
      }
    }

    if (this.fields.x) {
      const expireTimestamp = parseInt(this.fields.x, 10)
      const createTimestamp = this.fields.t ? parseInt(this.fields.t, 10) : 0
      if (this.fields.t && expireTimestamp < createTimestamp) {
        return this.result('invalid expiration date', 'invalid')
      }
      if (
        (this.allowedTimeSkew
          ? now - parseInt(this.allowedTimeSkew, 10)
          : now) > expireTimestamp
      ) {
        return this.result(`signature expired`, 'invalid')
      }
    }
  }

  debug(str) {
    console.debug(str)
  }

  headerCanonRelaxed(header) {
    // `|| []` prevents errors thrown when no match
    // `\s*` eats all FWS after the colon
    // eslint-disable-next-line prefer-const
    let [, headerName, headerValue] = /^([^:]+):\s*([^]*)$/.exec(header) || []

    if (!headerName) return header
    if (headerValue.length === 0) headerValue = '\r\n'

    let hc = `${headerName.trim().toLowerCase()}:${headerValue}`
    hc = hc.replace(/\r\n([\t ]+)/g, '$1')
    hc = hc.replace(/[\t ]+/g, ' ')
    hc = hc.replace(/[\t ]+(\r?\n)$/, '$1')
    return hc
  }

  addBodyLine(line) {
    if (this.runCb) return

    if (this.bodycanon === 'relaxed') {
      line = DKIMObject.canonicalize(line)
    }

    // Buffer any lines
    const isCRLF = line.length === 2 && line[0] === 0x0d && line[1] === 0x0a
    const isLF = line.length === 1 && line[0] === 0x0a
    if (isCRLF || isLF) {
      // Store any empty lines as both canonicalization algorithms
      // ignore all empty lines at the end of the message body.
      this.lineBuffer.push(line)
    } else {
      this.bodyFound = true
      if (this.lineBuffer.length > 0) {
        for (const v of this.lineBuffer) this.bh.update(v)
        this.lineBuffer = []
      }
      this.bh.update(line)
    }
  }

  result(error, result) {
    this.runCb = true
    return this.cb(error ? new Error(error) : null, {
      identity: this.identity,
      selector: this.fields.s,
      domain: this.fields.d,
      result,
    })
  }

  end() {
    if (this.runCb) return

    if (!this.bodyFound) {
      this.bh.update('\r\n')
    }

    if (!this.#bodyHashVerified()) return

    this.#feedSignedHeaders()
    this.#feedOwnSignature()
    this.#resolveAndVerify()
  }

  #bodyHashVerified() {
    const bh = this.bh.digest('base64')
    this.debug(`${this.identity}: bodyhash=${this.fields.bh} computed=${bh}`)
    if (bh !== this.fields.bh) {
      this.result('body hash did not verify', 'fail')
      return false
    }
    return true
  }

  #updateVerifier(data) {
    if (this.isEd25519) {
      this.headerData = Buffer.concat([
        this.headerData,
        typeof data === 'string' ? Buffer.from(data) : data,
      ])
    } else {
      this.verifier.update(data)
    }
  }

  #feedSignedHeaders() {
    for (const header of this.signedHeaders) {
      this.debug(`${this.identity}: canonicalize header: ${header}`)
      if (!this.headerIdx[header]) continue
      // RFC 6376 section 5.4.2, read headers from bottom to top
      const thisHeader = this.headerIdx[header].pop()
      if (!thisHeader) continue

      // Skip this signature if dkim-signature is specified
      if (header === 'dkim-signature') {
        if (md5(thisHeader) === this.sigMd5) {
          this.debug(`${this.identity}: skipped our own DKIM-Signature`)
          continue
        }
      }
      if (this.headercanon === 'simple') {
        this.#updateVerifier(thisHeader)
      } else if (this.headercanon === 'relaxed') {
        this.#updateVerifier(this.headerCanonRelaxed(thisHeader))
      }
    }
  }

  #feedOwnSignature() {
    // Add in our original DKIM-Signature header without the b= and trailing CRLF
    let ourSig = this.sig.replace(/([:;\s\t]|^)b=([^;]+)/, '$1b=')
    if (this.headercanon === 'relaxed') {
      ourSig = this.headerCanonRelaxed(ourSig)
    }
    ourSig = ourSig.replace(/\r\n$/, '')
    this.#updateVerifier(ourSig)
  }

  // dns.promises.resolveTxt raced against a timeout. The timeout rejects
  // with a tagged error so #resolveAndVerify can map it to tempfail.
  #resolveTxt(lookup) {
    let timer
    const timeout = new Promise((_resolve, reject) => {
      timer = setTimeout(() => {
        const e = new Error('DNS timeout')
        e.dkimTimeout = true
        reject(e)
      }, this.timeout * 1000)
    })

    return Promise.race([dns.promises.resolveTxt(lookup), timeout]).finally(
      () => clearTimeout(timer),
    )
  }

  async #resolveAndVerify() {
    const lookup = `${this.fields.s}._domainkey.${this.fields.d}`
    this.debug(
      `${this.identity}: DNS lookup ${lookup} (timeout= ${this.timeout}s)`,
    )

    let res
    try {
      res = await this.#resolveTxt(lookup)
    } catch (err) {
      if (this.runCb) return
      if (err.dkimTimeout) return this.result('DNS timeout', 'tempfail')
      switch (err.code) {
        case dns.NOTFOUND:
        case dns.NODATA:
        case dns.NXDOMAIN:
          return this.result('no key for signature', 'invalid')
        default:
          this.debug(`${this.identity}: DNS lookup error: ${err.code}`)
          return this.result('key unavailable', 'tempfail')
      }
    }

    if (this.runCb) return
    if (!res || res.length === 0)
      return this.result('no key for signature', 'invalid')
    if (res.length > 1) {
      this.debug(`${this.identity}: multiple DNS records found`)
      return this.result('multiple DNS records found', 'invalid')
    }

    for (const recordSegments of res) {
      const record = recordSegments.join('')
      if (!record.includes('p=')) {
        this.debug(`${this.identity}: ignoring TXT record: ${record}`)
        continue
      }
      this.debug(`${this.identity}: got DNS record: ${record}`)
      this.#parseDnsRecord(record)

      if (!this.#validateDnsFields()) return // result() already called
      return this.#verifyAndFinish()
    }

    // We didn't find a valid DKIM record for this signature
    this.result('no key for signature', 'invalid')
  }

  #parseDnsRecord(record) {
    const rec = record.replace(/\r?\n/g, '').replace(/\s+/g, '')
    for (const element of rec.split(';')) {
      const eqIdx = element.indexOf('=')
      if (eqIdx > 0) {
        this.dnsFields[element.slice(0, eqIdx)] = element.slice(eqIdx + 1)
      }
    }
  }

  // Returns false (and has already called result()) when the record is
  // unusable; true when verification should proceed.
  #validateDnsFields() {
    if (!this.dnsFields.v || this.dnsFields.v !== 'DKIM1') {
      this.result('invalid version', 'invalid')
      return false
    }
    if (this.dnsFields.g) {
      if (this.dnsFields.g !== '*') {
        let s = this.dnsFields.g
        // Escape any special regexp characters
        s = s.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&')
        // Make * a non-greedy match against anything except @
        s = s.replace('\\*', '[^@]*?')
        const reg = new RegExp(`^${s}@`)
        this.debug(
          `${this.identity}: matching ${this.dnsFields.g} against i=${this.fields.i} regexp=${reg.toString()}`,
        )
        if (!reg.test(this.fields.i)) {
          this.result('inapplicable key', 'invalid')
          return false
        }
      }
    } else {
      this.result('inapplicable key', 'invalid')
      return false
    }
    if (this.dnsFields.h) {
      // h= lists the hash algorithms the key owner considers acceptable.
      // Check that the hash algorithm used in the signature (a= field) is
      // in that list.  a= is "keytype-hashalg" e.g. "rsa-sha256".
      const acceptableHashes = this.dnsFields.h.split(':').map((h) => h.trim())
      const sigHash = this.fields.a.split('-').pop() // 'sha256' from 'rsa-sha256'
      if (!acceptableHashes.includes(sigHash)) {
        this.result('inappropriate hash algorithm', 'invalid')
        return false
      }
    }
    if (this.dnsFields.k) {
      // k= specifies the key type.  Extract the key-type component of a=
      // (everything before the first '-') and compare exactly.
      const sigKeyType = this.fields.a.split('-')[0] // 'rsa' from 'rsa-sha256'
      if (sigKeyType !== this.dnsFields.k) {
        this.result('inappropriate key type', 'invalid')
        return false
      }
    }
    if (this.dnsFields.t) {
      for (const flagElement of this.dnsFields.t.split(':')) {
        const flag = flagElement.trim()
        if (flag === 'y') {
          // Test mode
          this.testMode = true
        } else if (flag === 's') {
          // 'i' and 'd' domain must match exactly
          const iDomain = this.fields.i.slice(this.fields.i.indexOf('@') + 1)
          if (iDomain.toLowerCase() !== this.fields.d.toLowerCase()) {
            this.result('i/d selector domain mismatch (t=s)', 'invalid')
            return false
          }
        }
      }
    }
    if (!this.dnsFields.p) {
      this.result('key revoked', 'invalid')
      return false
    }
    return true
  }

  #verifyAndFinish() {
    let verified
    try {
      if (this.isEd25519) {
        const publicKey = crypto.createPublicKey({
          key: Buffer.from(this.dnsFields.p, 'base64'),
          format: 'der',
          type: 'spki',
        })
        verified = crypto.verify(
          null,
          this.headerData,
          publicKey,
          Buffer.from(this.fields.b, 'base64'),
        )
      } else {
        // crypto.verifier requires the key in PEM format
        this.publicKey = `-----BEGIN PUBLIC KEY-----\r\n${this.dnsFields.p.replace(
          /(.{1,76})/g,
          '$1\r\n',
        )}-----END PUBLIC KEY-----\r\n`
        verified = this.verifier.verify(
          this.publicKey,
          this.fields.b,
          'base64',
        )
      }
      this.debug(`${this.identity}: verified=${verified}`)
    } catch (e) {
      this.debug(`${this.identity}: verification error: ${e.message}`)
      return this.result('verification error', 'invalid')
    }
    return this.result(null, verified ? 'pass' : 'fail')
  }

  static canonicalize(bufin) {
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
}

export default DKIMObject
