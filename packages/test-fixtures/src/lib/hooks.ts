import { createRequire as __createRequire } from 'node:module'
import { fileURLToPath as __fileURLToPath } from 'node:url'
import { dirname as __pathDirname } from 'node:path'
import * as __cjsImport0 from './invoke'
import * as __cjsImport1 from '@tarakamail/email-address'

const __nativeRequire = __createRequire(import.meta.url)
const require = (specifier) => {
  switch (specifier) {
    case './invoke': return __cjsImport0.default ?? __cjsImport0
    case '@tarakamail/email-address': return __cjsImport1.default ?? __cjsImport1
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
'use strict'

const { Address } = require('@tarakamail/email-address')

const { invoke } = require('./invoke')

/**
 * Typed per-hook helpers.
 *
 *   const { rc, msg } = await callMail(plugin, conn, 'user@host')
 *
 * Each helper:
 *   - takes natural args (string addresses, not [new Address('<x>'), {}])
 *   - resolves method name from plugin.hooks[hookName] when possible
 *   - returns Promise<{rc, msg}> via the dual-mode invoke() dispatcher,
 *     passing the expected 4.0 hook arity so the dispatcher can tell a
 *     genuine 4.0 async hook from a 3.x callback hook declared `async`
 *
 * For plugins that export the hook method under a non-default name
 * (e.g. aliases registers 'aliases' for 'rcpt' via
 * `this.register_hook('rcpt', 'aliases')`), the helper finds it via
 * plugin.hooks (populated by register_hook). Callers can also pass
 * an explicit method name as the last argument when they need to bypass
 * the registry — useful for plugins that expose multiple methods on
 * one hook (priority ordering, etc.).
 */

const resolveMethod = (plugin, hookName, explicit) => {
  if (explicit) return explicit
  const registered = plugin.hooks?.[hookName]
  if (registered && registered.length) return registered[0]
  for (const name of [`hook_${hookName}`, hookName]) {
    if (typeof plugin[name] === 'function') return name
  }
  throw new Error(
    `no method on plugin '${plugin.name}' for hook '${hookName}' (looked at plugin.hooks, hook_${hookName}, ${hookName})`,
  )
}

const toAddress = (v) => {
  if (v instanceof Address) return v
  if (typeof v === 'string') return new Address(v.startsWith('<') ? v : `<${v}>`)
  if (v && typeof v === 'object' && v.address) return new Address(`<${v.address}>`)
  return v
}

const noArg = (hookName) => (plugin, conn, method) =>
  invoke(plugin, resolveMethod(plugin, hookName, method), [conn], { asyncArity: 1 })

const stringArg = (hookName) => (plugin, conn, arg, method) =>
  invoke(plugin, resolveMethod(plugin, hookName, method), [conn, arg], { asyncArity: 2 })

const addressArg = (hookName) => (plugin, conn, addr, params, method) => {
  // A bare string in the `params` slot means the caller is using the
  // 4-arg form to pass a method override (params is always an object).
  if (typeof params === 'string' && method === undefined) {
    method = params
    params = undefined
  }
  return invoke(plugin, resolveMethod(plugin, hookName, method), [conn, [toAddress(addr), params ?? {}]], {
    asyncArity: 2,
  })
}

exports.callConnect = noArg('connect')
exports.callHelo = stringArg('helo')
exports.callEhlo = stringArg('ehlo')
exports.callMail = addressArg('mail')
exports.callRcpt = addressArg('rcpt')
exports.callRcptOk = (plugin, conn, rcpt, method) =>
  invoke(plugin, resolveMethod(plugin, 'rcpt_ok', method), [conn, toAddress(rcpt)], { asyncArity: 2 })
exports.callData = noArg('data')
exports.callDataPost = noArg('data_post')
exports.callQueue = noArg('queue')
exports.callQueueOk = (plugin, conn, msg, method) =>
  invoke(plugin, resolveMethod(plugin, 'queue_ok', method), [conn, msg], { asyncArity: 2 })
exports.callDisconnect = noArg('disconnect')

exports.resolveMethod = resolveMethod
exports.toAddress = toAddress


const __cjsDefault = module.exports
export default __cjsDefault
const __cjsNamed0 = __cjsDefault.callConnect
export { __cjsNamed0 as callConnect }
const __cjsNamed1 = __cjsDefault.callData
export { __cjsNamed1 as callData }
const __cjsNamed2 = __cjsDefault.callDataPost
export { __cjsNamed2 as callDataPost }
const __cjsNamed3 = __cjsDefault.callDisconnect
export { __cjsNamed3 as callDisconnect }
const __cjsNamed4 = __cjsDefault.callEhlo
export { __cjsNamed4 as callEhlo }
const __cjsNamed5 = __cjsDefault.callHelo
export { __cjsNamed5 as callHelo }
const __cjsNamed6 = __cjsDefault.callMail
export { __cjsNamed6 as callMail }
const __cjsNamed7 = __cjsDefault.callQueue
export { __cjsNamed7 as callQueue }
const __cjsNamed8 = __cjsDefault.callQueueOk
export { __cjsNamed8 as callQueueOk }
const __cjsNamed9 = __cjsDefault.callRcpt
export { __cjsNamed9 as callRcpt }
const __cjsNamed10 = __cjsDefault.callRcptOk
export { __cjsNamed10 as callRcptOk }
const __cjsNamed11 = __cjsDefault.resolveMethod
export { __cjsNamed11 as resolveMethod }
const __cjsNamed12 = __cjsDefault.toAddress
export { __cjsNamed12 as toAddress }
