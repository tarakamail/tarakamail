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
//queue/lmtp

'use strict'

let outbound

exports.register = function () {
    this.load_lmtp_ini()
    outbound = this.haraka_require('outbound')
}

exports.load_lmtp_ini = function () {
    this.cfg = this.config.get('lmtp.ini', () => {
        this.load_lmtp_ini()
    })
}

exports.hook_get_mx = function (next, hmail, domain) {
    if (!hmail.todo.notes.using_lmtp) return next()

    const section = this.cfg[domain] || this.cfg.main

    const mx = {
        using_lmtp: true,
        priority: 0,
        exchange: section.host ?? '127.0.0.1',
        port: section.port ?? 24,
    }

    if (section.path) mx.path = section.path

    next(OK, mx)
}

exports.hook_queue = (next, connection) => {
    const txn = connection?.transaction
    if (!txn) return next()

    const q_wants = txn.notes.get('queue.wants')

    if (q_wants && q_wants !== 'lmtp') return next()

    txn.notes.using_lmtp = true
    outbound.send_trans_email(txn, next)
}


const __cjsDefault = module.exports
export default __cjsDefault
const __cjsNamed0 = __cjsDefault.hook_get_mx
export { __cjsNamed0 as hook_get_mx }
const __cjsNamed1 = __cjsDefault.hook_queue
export { __cjsNamed1 as hook_queue }
const __cjsNamed2 = __cjsDefault.load_lmtp_ini
export { __cjsNamed2 as load_lmtp_ini }
const __cjsNamed3 = __cjsDefault.register
export { __cjsNamed3 as register }
