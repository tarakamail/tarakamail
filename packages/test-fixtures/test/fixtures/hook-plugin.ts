import { createRequire as __createRequire } from 'node:module'
import { fileURLToPath as __fileURLToPath } from 'node:url'
import { dirname as __pathDirname } from 'node:path'

const __nativeRequire = __createRequire(import.meta.url)
const require = (specifier) => {
  switch (specifier) {
    default: {
      const loaded = __nativeRequire(specifier)
      return loaded?.default ?? loaded
    }
  }
}
require.resolve = __nativeRequire.resolve
require.cache = __nativeRequire.cache
require.main = __nativeRequire.main
require.extensions = __nativeRequire.extensions
const module = { exports: {} }
const exports = module.exports
const __filename = __fileURLToPath(import.meta.url)
const __dirname = __pathDirname(__filename)
exports.register = function () {
  this.register_hook('rcpt', 'hook_rcpt_echo')
  this.register_hook('connect', 'connect_echo')
  this.register_hook('helo', 'helo_echo')
  this.register_hook('mail', 'mail_echo')
  this.register_hook('data_post', 'data_post_async')
  this.register_hook('queue', 'queue_returns_array')
}

// 3.x callback-style: echoes params back via next(rc, msg).
exports.hook_rcpt_echo = function (next, connection, params) {
  const [rc, msg] = params ?? []
  next(rc, msg)
}

exports.connect_echo = function (next, connection) {
  connection.notes.last_connect = true
  next()
}

exports.helo_echo = function (next, connection, host) {
  connection.notes.last_helo = host
  next()
}

exports.mail_echo = function (next, connection, params) {
  const [addr] = params
  connection.notes.last_mail_from = addr?.address
  next()
}

// 4.0-style async returning an object.
exports.data_post_async = async function (connection) {
  connection.notes.last_data_post = true
  return { rc: 902 /* DENY */, msg: 'no thanks' }
}

// 4.0-style async returning an [rc, msg] tuple.
exports.queue_returns_array = async function (connection) {
  connection.notes.last_queue = true
  return [903 /* DENYSOFT */, 'try later']
}


const __cjsDefault = module.exports
export default __cjsDefault
const __cjsNamed0 = __cjsDefault.connect_echo
export { __cjsNamed0 as connect_echo }
const __cjsNamed1 = __cjsDefault.data_post_async
export { __cjsNamed1 as data_post_async }
const __cjsNamed2 = __cjsDefault.helo_echo
export { __cjsNamed2 as helo_echo }
const __cjsNamed3 = __cjsDefault.hook_rcpt_echo
export { __cjsNamed3 as hook_rcpt_echo }
const __cjsNamed4 = __cjsDefault.mail_echo
export { __cjsNamed4 as mail_echo }
const __cjsNamed5 = __cjsDefault.queue_returns_array
export { __cjsNamed5 as queue_returns_array }
const __cjsNamed6 = __cjsDefault.register
export { __cjsNamed6 as register }
