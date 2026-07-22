import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'

import dns from 'node:dns/promises'
import net from 'node:net'
import ipaddr from 'ipaddr.js'
import netUtils from '@tarakamail/core/net'
const capitalize = (name) => name[0].toUpperCase() + name.slice(1)

// spf




class SPF {
  constructor(count, beenThere, voidCount) {
    // For macro expansion
    // This should be set before check_host() is called
    this.helo = 'unknown'
    this.spfRecord = ''

    // Store any matching include record for analysis
    this.spfRecordIncludeMatch = {}

    // RFC 7208 §4.6.4
    // Limit the number of mechanisms/modifiers that require DNS lookups to complete.
    this.count = 0

    // If we have recursed we are supplied the count
    if (count) this.count = count

    // Prevent circular references, this isn't covered in the RFC
    this.beenThere = {}
    if (beenThere) this.beenThere = beenThere

    // RFC 7208 §4.6.4: a "void lookup" is a DNS query returning rcode 0
    // with no answers or rcode 3 (NXDOMAIN). The default ceiling is two;
    // a third void produces PermError.
    this.voidCount = 0
    if (voidCount) this.voidCount = voidCount

    // RFC 7208 §4.6.4
    this.LIMIT = 10
    this.voidLimit = 2

    // Per-call DNS timeout in ms. The outer plugin hook timer bounds
    // the whole evaluation; this bounds each individual DNS query so a
    // single slow/black-holed resolver can't burn the entire hook
    // budget on one mechanism. Set to 0 to disable.
    this.dnsTimeoutMs = 30000

    // Constants
    this.spfNone = 1
    this.spfPass = 2
    this.spfFail = 3
    this.spfSoftfail = 4
    this.spfNeutral = 5
    this.spfTemperror = 6
    this.spfPermerror = 7

    this.mechIp4 = this.mechIp
    this.mechIp6 = this.mechIp

    // Used for tests only
    this._foundMxAddrs = []

    // DNS resolver. Defaults to node:dns/promises; tests inject a
    // resolver pointed at haraka-test-fixtures' fake DNS server so the
    // real node:dns path is exercised without hitting the public DNS.
    this.resolver = dns
  }

  constTranslate(value) {
    const t = {}
    for (const k in this) {
      if (typeof this[k] === 'number') {
        t[this[k]] = k.toUpperCase()
      }
    }
    if (t[value]) return t[value]
    return 'UNKNOWN'
  }

  result(value) {
    switch (value) {
      case this.spfNone:
        return 'None'
      case this.spfPass:
        return 'Pass'
      case this.spfFail:
        return 'Fail'
      case this.spfSoftfail:
        return 'SoftFail'
      case this.spfNeutral:
        return 'Neutral'
      case this.spfTemperror:
        return 'TempError'
      case this.spfPermerror:
        return 'PermError'
      default:
        return `Unknown (${value})`
    }
  }

  returnConst(qualifier) {
    switch (qualifier) {
      case '+':
        return this.spfPass
      case '-':
        return this.spfFail
      case '~':
        return this.spfSoftfail
      case '?':
        return this.spfNeutral
      default:
        return this.spfPermerror
    }
  }

  expandMacros(str) {
    const macro = /%{([slodipvh])((?:(?:\d+)?r?)?)?([-.+,/_=])?}/gi
    let match
    while ((match = macro.exec(str))) {
      // match[1] = macro-letter
      // match[2] = transformers
      // match[3] = delimiter
      if (!match[3]) match[3] = '.'
      let strip = /(\d+)/.exec(match[2])
      if (strip) strip = strip[1]

      const reverse = `${match[2]}`.indexOf('r') !== -1
      let replace
      let kind
      switch (match[1]) {
        case 's': // sender
          replace = this.mailFrom
          break
        case 'l': // local-part of sender
          replace = this.mailFrom.split('@')[0]
          break
        case 'o': // domain of sender
          replace = this.mailFrom.split('@')[1]
          break
        case 'd': // domain
          replace = this.domain
          break
        case 'i': // IP
          replace = this.ip
          break
        case 'p': // validated domain name of IP (RFC 7208 §7.3)
          // Set by the plugin from the fcrdns plugin's validated-PTR
          // list. RFC §7.3 says "do not use" — kept for completeness.
          replace = this.pName || 'unknown'
          break
        case 'v': // IP version
          try {
            if (this.ipVer === 'ipv4') kind = 'in-addr'
            if (this.ipVer === 'ipv6') kind = 'ip6'
            replace = kind
          } catch {}
          break
        case 'h': // EHLO/HELO domain
          replace = this.helo
          break
      }
      // Process any transformers
      if (replace) {
        if (reverse || strip) {
          replace = replace.split(match[3])
          if (strip) {
            strip = strip > replace.length ? replace.length : strip
            replace = replace.slice(0, strip)
          }
          if (reverse) replace = replace.reverse()
          replace = replace.join('.')
        }
        str = str.replace(match[0], replace)
      }
    }
    // Process any other expansions
    return str.replace(/%_/g, ' ').replace(/%-/g, '%20').replace(/%%/g, '%')
  }

  logDebug(str) {
    console.error(str)
  }

  // RFC 7208 §4.6.4 void lookup: rcode 0 with no answers or rcode 3.
  // node:dns surfaces both as ENODATA/ENOTFOUND-family error codes.
  _isVoidErr(err) {
    return (
      err &&
      (err.code === dns.NOTFOUND ||
        err.code === dns.NODATA ||
        err.code === dns.NXDOMAIN)
    )
  }

  // Bound an individual DNS-producing promise. On timeout, reject with
  // a code that the existing catch blocks route to TempError.
  _withTimeout(promise, label) {
    if (!this.dnsTimeoutMs) return promise
    let timer
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        const e = new Error(
          `SPF DNS timeout (${label}) after ${this.dnsTimeoutMs}ms`,
        )
        e.code = 'ETIMEOUT'
        reject(e)
      }, this.dnsTimeoutMs)
      timer.unref?.()
    })
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
  }

  validIp(ip) {
    const ipSplit = /^:([^/ ]+)(?:\/([^ ]+))?$/.exec(ip)
    if (!ipSplit) {
      this.logDebug(`invalid IP address: ${ip}`)
      return false
    }
    if (!ipaddr.isValid(ipSplit[1])) {
      this.logDebug(`invalid IP address: ${ipSplit[1]}`)
      return false
    }
    return true
  }

  async checkHost(ip, domain, mailFrom) {
    domain = domain.toLowerCase()
    mailFrom = mailFrom ? mailFrom.toLowerCase() : `postmaster@${domain}`
    this.ipaddr = ipaddr.parse(ip)
    this.ipVer = this.ipaddr.kind()
    if (this.ipVer === 'ipv6') {
      this.ip = this.ipaddr.toString()
    } else {
      this.ip = ip
    }
    this.domain = domain
    this.mailFrom = mailFrom

    this.logDebug(`ip=${ip} domain=${domain} mail_from=${mailFrom}`)

    const mechArray = []
    const modArray = []

    // Get the SPF record for domain
    let txtRrs
    try {
      txtRrs = await this._withTimeout(
        this.resolver.resolveTxt(domain),
        `resolveTxt ${domain}`,
      )
    } catch (err) {
      this.logDebug(`error looking up TXT record: ${err.message}`)
      if (this._isVoidErr(err)) {
        this.voidCount++
        return this.spfNone
      }
      return this.spfTemperror
    }

    let spfRecord
    let match
    for (let txtRr of txtRrs) {
      // txt_rr might be an array, so handle that case
      if (Array.isArray(txtRr)) {
        txtRr = txtRr.join('')
      }

      match = /^(v=spf1(?:$|\s.+$))/i.exec(txtRr)
      if (!match) {
        this.logDebug(`discarding TXT record: ${txtRr}`)
        continue
      }

      if (!spfRecord) {
        this.logDebug(`found SPF record for domain ${domain}: ${match[1]}`)
        spfRecord = match[1].replace(/\s+/, ' ').toLowerCase()
      } else {
        this.logDebug(
          `found additional SPF record for domain ${domain}: ${match[1]}`,
        )
        return this.spfPermerror
      }
    }

    if (!spfRecord) return this.spfNone // No SPF record?

    // Store the SPF record used in the object
    this.spfRecord = spfRecord

    // Validate SPF record and build call chain
    const mechRegexp1 = /^([-+~?])?(all|a|mx|ptr)$/
    const mechRegexp2 =
      /^([-+~?])?(a|mx|ptr|ip4|ip6|include|exists)((?::[^/ ]+(?:\/\d+(?:\/\/\d+)?)?)|\/\d+(?:\/\/\d+)?)$/
    const modRegexp = /^([^ =]+)=([a-z0-9:/._-]+)$/
    const split = spfRecord.split(' ')

    for (const mechanism of split) {
      if (!mechanism) continue // Skip blanks

      const obj = {}
      if (
        (match = mechRegexp1.exec(mechanism) || mechRegexp2.exec(mechanism))
      ) {
        // match:  1=qualifier, 2=mechanism, 3=optional args
        if (!match[1]) match[1] = '+'
        this.logDebug(`found mechanism: ${match}`)

        if (match[2] === 'ip4' || match[2] === 'ip6') {
          if (!this.validIp(match[3])) return this.spfPermerror
        } else {
          // Validate macro strings
          if (match[3] && /%[^{%+-]/.exec(match[3])) {
            this.logDebug('invalid macro string')
            return this.spfPermerror
          }
          if (match[3]) {
            // Expand macros
            match[3] = this.expandMacros(match[3])
          }
        }

        obj[match[2]] = [match[1], match[3]]
        mechArray.push(obj)
        // console.log(mech_array)
      } else if ((match = modRegexp.exec(mechanism))) {
        this.logDebug(`found modifier: ${match}`)
        // match[1] = modifier
        // match[2] = name
        // Make sure we have a method
        if (!this[`mod${capitalize(match[1])}`]) {
          this.logDebug(`skipping unknown modifier: ${match[1]}`)
        } else {
          obj[match[1]] = match[2]
          modArray.push(obj)
          // console.log(mod_array)
        }
      } else {
        // Syntax error
        this.logDebug(`syntax error: ${mechanism}`)
        return this.spfPermerror
      }
    }

    this.logDebug(`SPF record for '${this.domain}' validated OK`)

    // Run all the mechanisms first
    for (const mech of mechArray) {
      const [func] = Object.keys(mech)
      const args = mech[func]
      this.logDebug(
        `running mechanism: ${func} args=${args} domain=${this.domain}`,
      )

      // RFC 7208 §4.6.4: at most 10 DNS-producing terms.
      if (this.count >= this.LIMIT) {
        this.logDebug('lookup limit reached')
        return this.spfPermerror
      }

      const result = await this[`mech${capitalize(func)}`](
        args && args.length ? args[0] : null,
        args && args.length ? args[1] : null,
      )

      // Re-check after the mechanism ran: it may have bumped this.count
      // past the limit internally, and we must not honor its verdict.
      if (this.count > this.LIMIT) {
        this.logDebug('lookup limit reached')
        return this.spfPermerror
      }
      if (this.voidCount > this.voidLimit) {
        this.logDebug('void-lookup limit reached')
        return this.spfPermerror
      }

      // If we have a result other than SPF_NONE
      if (result && result !== this.spfNone) return result
    }

    // run any modifiers
    for (const mod of modArray) {
      const [func] = Object.keys(mod)
      const args = mod[func]
      this.logDebug(
        `running modifier: ${func} args=${args} domain=${this.domain}`,
      )

      if (this.count >= this.LIMIT) {
        this.logDebug('lookup limit reached')
        return this.spfPermerror
      }

      const result = await this[`mod${capitalize(func)}`](args)

      if (this.count > this.LIMIT) {
        this.logDebug('lookup limit reached')
        return this.spfPermerror
      }
      if (this.voidCount > this.voidLimit) {
        this.logDebug('void-lookup limit reached')
        return this.spfPermerror
      }

      // Return any result that is not SPF_NONE
      if (result && result !== this.spfNone) return result
    }

    return this.spfNeutral // default if no more mechanisms
  }

  async mechAll(qualifier) {
    return this.returnConst(qualifier)
  }

  async mechInclude(qualifier, args) {
    const domain = args.substr(1)
    // Avoid circular references
    if (this.beenThere[domain]) {
      this.logDebug(`circular reference detected: ${domain}`)
      return this.spfNone
    }
    this.count++
    this.beenThere[domain] = true
    // Recurse, sharing count/void_count budgets per RFC 7208 §4.6.4.
    const recurse = new SPF(this.count, this.beenThere, this.voidCount)
    recurse.resolver = this.resolver
    recurse.dnsTimeoutMs = this.dnsTimeoutMs
    try {
      const result = await recurse.checkHost(this.ip, domain, this.mailFrom)
      this.count = recurse.count
      this.voidCount = recurse.voidCount
      this.logDebug(
        `mech_include: domain=${domain} returned=${this.constTranslate(result)}`,
      )
      switch (result) {
        case this.spfPass:
          // Store matching "include" mechanisms
          this.spfRecordIncludeMatch = {
            ...this.spfRecordIncludeMatch,
            ...recurse.spfRecordIncludeMatch,
          }
          this.spfRecordIncludeMatch[domain] = recurse.spfRecord
          return this.spfPass
        case this.spfFail:
        case this.spfSoftfail:
        case this.spfNeutral:
          return this.spfNone
        case this.spfTemperror:
          return this.spfTemperror
        default:
          return this.spfPermerror
      }
    } catch (err) {
      this.logDebug(`mech_include: ${domain} error: ${err.message}`)
      return this.spfTemperror
    }
  }

  async mechExists(qualifier, args) {
    this.count++
    const exists = args.substr(1)

    try {
      const addrs = await this._withTimeout(
        this.resolver.resolve(exists),
        `resolve ${exists}`,
      )
      this.logDebug(`mech_exists: ${exists} result=${addrs.join(',')}`)
      return this.returnConst(qualifier)
    } catch (err) {
      this.logDebug(`mech_exists: ${err}`)
      if (this._isVoidErr(err)) {
        this.voidCount++
        return this.spfNone
      }
      return this.spfTemperror
    }
  }

  async mechA(qualifier, args) {
    this.count++
    // Parse any arguments
    let cm
    let cidr4
    let cidr6
    if (args && (cm = /\/(\d+)(?:\/\/(\d+))?$/.exec(args))) {
      cidr4 = cm[1]
      cidr6 = cm[2]
    }
    let dm
    let domain = this.domain
    if (args && (dm = /^:([^/ ]+)/.exec(args))) {
      domain = dm[1]
    }
    // Calculate with IP method to use
    let resolveMethod
    let cidr
    if (this.ipVer === 'ipv4') {
      cidr = cidr4
      resolveMethod = 'resolve4'
    } else if (this.ipVer === 'ipv6') {
      cidr = cidr6
      resolveMethod = 'resolve6'
    }
    // Use current domain
    let addrs
    try {
      addrs = await this._withTimeout(
        this.resolver[resolveMethod](domain),
        `${resolveMethod} ${domain}`,
      )
    } catch (err) {
      this.logDebug(`mech_a: ${err}`)
      if (this._isVoidErr(err)) {
        this.voidCount++
        return this.spfNone
      }
      return this.spfTemperror
    }

    if (!addrs) return this.spfNone

    for (const addr of addrs) {
      if (cidr) {
        // CIDR
        const range = ipaddr.parse(addr)
        if (this.ipaddr.match(range, cidr)) {
          this.logDebug(`mech_a: ${this.ip} => ${addr}/${cidr}: MATCH!`)
          return this.returnConst(qualifier)
        } else {
          this.logDebug(`mech_a: ${this.ip} => ${addr}/${cidr}: NO MATCH`)
        }
      } else {
        if (addr === this.ip) {
          return this.returnConst(qualifier)
        } else {
          this.logDebug(`mech_a: ${this.ip} => ${addr}: NO MATCH`)
        }
      }
    }
    return this.spfNone
  }

  async mechMx(qualifier, args) {
    this.count++
    // Parse any arguments
    let cm
    let cidr4
    let cidr6
    if (args && (cm = /\/(\d+)((?:\/\/(\d+))?)$/.exec(args))) {
      cidr4 = cm[1]
      cidr6 = cm[2]
    }
    let dm
    let domain = this.domain
    if (args && (dm = /^:([^/ ]+)/.exec(args))) {
      domain = dm[1]
    }
    // Fetch the MX records for the specified domain
    let mxes
    try {
      mxes = await this._withTimeout(
        netUtils.getMx(domain),
        `get_mx ${domain}`,
      )
      mxes = mxes.filter((mx) => !net.isIP(mx.exchange)) // remove implicit MX
    } catch (err) {
      if (this._isVoidErr(err)) {
        this.voidCount++
        return this.spfNone
      }
      return this.spfTemperror
    }

    let addresses = []
    // RFC 7208 §4.6.4
    if (mxes.length > this.LIMIT) return this.spfPermerror

    let cidr
    for (const element of mxes) {
      const mx = element.exchange
      // Calculate which IP method to use
      let resolveMethod
      if (this.ipVer === 'ipv4') {
        cidr = cidr4
        resolveMethod = 'resolve4'
      } else if (this.ipVer === 'ipv6') {
        cidr = cidr6
        resolveMethod = 'resolve6'
      }

      let addrs = []
      try {
        addrs = await this._withTimeout(
          this.resolver[resolveMethod](mx),
          `${resolveMethod} ${mx}`,
        )
      } catch (err) {
        if (!this._isVoidErr(err)) return this.spfTemperror
      }

      this.logDebug(`mech_mx: mx=${mx} addresses=${addrs?.join(',')}`)
      addresses = addrs ? addrs.concat(addresses) : []
    }

    if (!addresses.length) return this.spfNone
    this._foundMxAddrs = addresses

    // All queries run; see if our IP matches
    if (cidr) {
      // CIDR match type
      for (const address of addresses) {
        const range = ipaddr.parse(address)
        if (this.ipaddr.match(range, cidr)) {
          this.logDebug(`mech_mx: ${this.ip} => ${address}/${cidr}: MATCH!`)
          return this.returnConst(qualifier)
        } else {
          this.logDebug(`mech_mx: ${this.ip} => ${address}/${cidr}: NO MATCH`)
        }
      }
      // No matches
      return this.spfNone
    } else {
      if (addresses.includes(this.ip)) {
        this.logDebug(`mech_mx: ${this.ip} => ${addresses.join(',')}: MATCH!`)
        return this.returnConst(qualifier)
      } else {
        this.logDebug(
          `mech_mx: ${this.ip} => ${addresses.join(',')}: NO MATCH`,
        )
        return this.spfNone
      }
    }
  }

  async mechPtr(qualifier, args) {
    this.count++
    let dm
    let domain = this.domain
    if (args && (dm = /^:([^/ ]+)/.exec(args))) {
      domain = dm[1]
    }
    // First do a PTR lookup for the connecting IP
    let ptrs
    try {
      ptrs = await this._withTimeout(
        this.resolver.reverse(this.ip),
        `reverse ${this.ip}`,
      )
    } catch (err) {
      this.logDebug(`mech_ptr: lookup=${this.ip} => ${err}`)
      if (this._isVoidErr(err)) this.voidCount++
      return this.spfNone
    }

    let resolveMethod
    if (this.ipVer === 'ipv4') resolveMethod = 'resolve4'
    if (this.ipVer === 'ipv6') resolveMethod = 'resolve6'
    const names = []
    // RFC 7208 §4.6.4
    if (ptrs.length > this.LIMIT) return this.spfPermerror

    for (const ptr of ptrs) {
      try {
        const addrs = await this._withTimeout(
          this.resolver[resolveMethod](ptr),
          `${resolveMethod} ${ptr}`,
        )
        for (const addr of addrs) {
          if (addr === this.ip) {
            this.logDebug(`mech_ptr: ${this.ip} => ${ptr} => ${addr}: MATCH!`)
            names.push(ptr.toLowerCase())
          } else {
            this.logDebug(
              `mech_ptr: ${this.ip} => ${ptr} => ${addr}: NO MATCH`,
            )
          }
        }
      } catch (err) {
        // Skip on error
        this.logDebug(`mech_ptr: lookup=${ptr} => ${err}`)
        continue
      }
    }

    // RFC 7208 §5.5: a PTR mechanism matches when the validated name
    // equals the target domain or is a subdomain of it. Suffix match
    // with a leading-dot boundary; no regex, so no metacharacter
    // escaping concerns.
    const target = domain.toLowerCase()
    const dotTarget = `.${target}`
    for (const name of names) {
      const lname = name.toLowerCase()
      if (lname === target || lname.endsWith(dotTarget)) {
        this.logDebug(`mech_ptr: ${name} => ${domain}: MATCH!`)
        return this.returnConst(qualifier)
      }
      this.logDebug(`mech_ptr: ${name} => ${domain}: NO MATCH`)
    }
    return this.spfNone
  }

  async mechIp(qualifier, args) {
    const cidr = args.substr(1)
    const match = /^([^/ ]+)(?:\/(\d+))?$/.exec(cidr)
    if (!match) return this.spfNone

    // match[1] == ip
    // match[2] == mask
    try {
      if (!match[2]) {
        // Default masks for each IP version
        if (this.ipVer === 'ipv4') match[2] = '32'
        if (this.ipVer === 'ipv6') match[2] = '128'
      }
      const range = ipaddr.parse(match[1])
      const rtype = range.kind()
      if (this.ipVer !== rtype) {
        this.logDebug(`mech_ip: ${this.ip} => ${cidr}: SKIP`)
        return this.spfNone
      }
      if (this.ipaddr.match(range, match[2])) {
        this.logDebug(`mech_ip: ${this.ip} => ${cidr}: MATCH!`)
        return this.returnConst(qualifier)
      } else {
        this.logDebug(`mech_ip: ${this.ip} => ${cidr}: NO MATCH`)
      }
    } catch (e) {
      this.logDebug(e.message)
      return this.spfPermerror
    }
    return this.spfNone
  }

  async modRedirect(domain) {
    // Avoid circular references
    if (this.beenThere[domain]) {
      this.logDebug(`circular reference detected: ${domain}`)
      return this.spfNone
    }
    this.count++
    this.beenThere[domain] = 1
    return await this.checkHost(this.ip, domain, this.mailFrom)
  }

  async modExp() {
    // NOT IMPLEMENTED
    return this.spfNone
  }

  async modV() {
    return this.spfNone
  }
}

export { SPF }
