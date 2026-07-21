import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/constants'

import { isIPv6 } from 'node:net'

import ipaddr from 'ipaddr.js'
// This plugin checks for clients that talk before we sent a response

function register() {
  this.load_config()
  this.register_hook('connect_init', 'early_talker')
  this.register_hook('data', 'early_talker')
}

function load_config() {
  this.cfg = this.config.get(
    'early_talker.ini',
    {
      booleans: ['+main.reject'],
    },
    () => {
      this.load_config()
    },
  )

  // Generate a white list of IP addresses. The [ip_whitelist] section is
  // optional; default to {} so Object.keys() never throws.
  this.whitelist = this.load_ip_list(Object.keys(this.cfg.ip_whitelist ?? {}))

  // Always reset pause so a hot-reload that drops main.pause re-disables the
  // delay rather than retaining the prior value.
  this.pause = this.cfg.main?.pause ? this.cfg.main.pause * 1000 : undefined
}

function early_talker(next, connection) {
  const plugin = this
  if (!plugin.pause) return next()
  if (!plugin.should_check(connection)) return next()

  function check() {
    if (!connection) return next()
    if (!connection.early_talker) {
      connection.results.add(plugin, { pass: 'early' })
      return next()
    }
    connection.results.add(plugin, { fail: 'early' })
    if (!plugin.cfg.main.reject) return next()
    return next(DENYDISCONNECT, 'You talk too soon')
  }

  let { pause } = plugin
  if (plugin.hook === 'connect_init') {
    const elapsed = Date.now() - connection.start_time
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
function ip_in_list(ip) {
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
let load_ip_list = (list) => {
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

function should_check(connection) {
  // Skip delays for privileged senders

  if (connection.notes.auth_user) {
    connection.results.add(this, { skip: 'authed' })
    return false
  }

  if (connection.relaying) {
    connection.results.add(this, { skip: 'relay' })
    return false
  }

  if (this.ip_in_list(connection.remote.ip)) {
    connection.results.add(this, { skip: 'whitelist' })
    return false
  }

  const karma = connection.results.get('karma')
  if (karma && karma.good > 0) {
    connection.results.add(this, { skip: '+karma' })
    return false
  }

  if (connection.remote.is_local) {
    connection.results.add(this, { skip: 'local_ip' })
    return false
  }

  if (connection.remote.is_private) {
    connection.results.add(this, { skip: 'private_ip' })
    return false
  }

  return true
}

export { early_talker, ip_in_list, load_config, load_ip_list, register, should_check }

const plugin = { early_talker, ip_in_list, load_config, load_ip_list, register, should_check }
export default plugin
