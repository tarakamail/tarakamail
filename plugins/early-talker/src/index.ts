import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'

import { isIPv6 } from 'node:net'

import ipaddr from 'ipaddr.js'
// This plugin checks for clients that talk before we sent a response

function register() {
  this.loadConfig()
  this.registerHook('connect_init', 'early_talker')
  this.registerHook('data', 'early_talker')
}

function loadConfig() {
  this.cfg = this.config.get(
    'early_talker.ini',
    {
      booleans: ['+main.reject'],
    },
    () => {
      this.loadConfig()
    },
  )

  // Generate a white list of IP addresses. The [ip_whitelist] section is
  // optional; default to {} so Object.keys() never throws.
  this.whitelist = this.loadIpList(Object.keys(this.cfg.ipWhitelist ?? {}))

  // Always reset pause so a hot-reload that drops main.pause re-disables the
  // delay rather than retaining the prior value.
  this.pause = this.cfg.main?.pause ? this.cfg.main.pause * 1000 : undefined
}

function earlyTalker(next, connection) {
  const plugin = this
  if (!plugin.pause) return next()
  if (!plugin.shouldCheck(connection)) return next()

  function check() {
    if (!connection) return next()
    if (!connection.earlyTalker) {
      connection.results.add(plugin, { pass: 'early' })
      return next()
    }
    connection.results.add(plugin, { fail: 'early' })
    if (!plugin.cfg.main.reject) return next()
    return next(DENYDISCONNECT, 'You talk too soon')
  }

  let { pause } = plugin
  if (plugin.hook === 'connect_init') {
    const elapsed = Date.now() - connection.startTime
    if (elapsed > plugin.pause) {
      // Something else already waited
      return check()
    }
    pause = plugin.pause - elapsed
  }

  setTimeout(() => {
    check()
  }, pause)
}

/**
 * Check if an ip is whitelisted
 *
 * @param  {String} ip       The remote IP to verify
 * @return {Boolean}         True if is whitelisted
 */
function ipInList(ip) {
  if (!this.whitelist) return false

  const ipobj = ipaddr.parse(ip)

  for (const element of this.whitelist) {
    try {
      if (ipobj.match(element)) return true
    } catch (ignore) {}
  }
  return false
}

/**
 * Convert config ip to ipaddr objects
 *
 * @param  {Array} list A list of IP addresses / subnets
 * @return {Array}      The converted array
 */
let loadIpList = (list) => {
  const whitelist = []

  for (const element of list) {
    try {
      let addr = element
      if (addr.match(/\/\d+$/)) {
        addr = ipaddr.parseCIDR(addr)
      } else {
        addr = ipaddr.parseCIDR(addr + (isIPv6(addr) ? '/128' : '/32'))
      }

      whitelist.push(addr)
    } catch (ignore) {}
  }
  return whitelist
}

function shouldCheck(connection) {
  // Skip delays for privileged senders

  if (connection.notes.authUser) {
    connection.results.add(this, { skip: 'authed' })
    return false
  }

  if (connection.relaying) {
    connection.results.add(this, { skip: 'relay' })
    return false
  }

  if (this.ipInList(connection.remote.ip)) {
    connection.results.add(this, { skip: 'whitelist' })
    return false
  }

  const karma = connection.results.get('karma')
  if (karma && karma.good > 0) {
    connection.results.add(this, { skip: '+karma' })
    return false
  }

  if (connection.remote.isLocal) {
    connection.results.add(this, { skip: 'local_ip' })
    return false
  }

  if (connection.remote.isPrivate) {
    connection.results.add(this, { skip: 'private_ip' })
    return false
  }

  return true
}

export { earlyTalker, ipInList, loadConfig, loadIpList, register, shouldCheck }

const plugin = { earlyTalker, ipInList, loadConfig, loadIpList, register, shouldCheck }
export default plugin
