import { createRequire as __createRequire } from 'node:module'
import { fileURLToPath as __fileURLToPath } from 'node:url'
import { dirname as __pathDirname } from 'node:path'
import * as __cjsImport0 from './lib/assertions'
import * as __cjsImport1 from './lib/connection'
import * as __cjsImport2 from './lib/dns'
import * as __cjsImport3 from './lib/helpers'
import * as __cjsImport4 from './lib/hooks'
import * as __cjsImport5 from './lib/line_socket'
import * as __cjsImport6 from './lib/logger'
import * as __cjsImport7 from './lib/plugin'
import * as __cjsImport8 from './lib/stub'
import * as __cjsImport9 from './lib/transaction'
import * as __cjsImport10 from './lib/util_hmailitem'
import * as __cjsImport11 from '@tarakamail/constants'
import * as __cjsImport12 from '@tarakamail/results'
import * as __cjsImport13 from '@tarakamail/test-fixtures'

const __nativeRequire = __createRequire(import.meta.url)
const require = (specifier) => {
  switch (specifier) {
    case './lib/assertions': return __cjsImport0.default ?? __cjsImport0
    case './lib/connection': return __cjsImport1.default ?? __cjsImport1
    case './lib/dns': return __cjsImport2.default ?? __cjsImport2
    case './lib/helpers': return __cjsImport3.default ?? __cjsImport3
    case './lib/hooks': return __cjsImport4.default ?? __cjsImport4
    case './lib/line_socket': return __cjsImport5.default ?? __cjsImport5
    case './lib/logger': return __cjsImport6.default ?? __cjsImport6
    case './lib/plugin': return __cjsImport7.default ?? __cjsImport7
    case './lib/stub': return __cjsImport8.default ?? __cjsImport8
    case './lib/transaction': return __cjsImport9.default ?? __cjsImport9
    case './lib/util_hmailitem': return __cjsImport10.default ?? __cjsImport10
    case '@tarakamail/constants': return __cjsImport11.default ?? __cjsImport11
    case '@tarakamail/results': return __cjsImport12.default ?? __cjsImport12
    case '@tarakamail/test-fixtures': return __cjsImport13.default ?? __cjsImport13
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
// install @tarakamail/constants globals (OK, DENY, DENYSOFT, ...) on require so
// test files can reference them at module top-level (e.g. inside a `cases`
// table) without first constructing a Plugin.
require('@tarakamail/constants').import(global)

exports.results = require('@tarakamail/results')
exports.result_store = exports.results

exports.connection = require('./lib/connection')
exports.dns = require('./lib/dns')
exports.helpers = require('./lib/helpers')
exports.hooks = require('./lib/hooks')
exports.assertions = require('./lib/assertions')
exports.line_socket = require('./lib/line_socket')
exports.logger = require('./lib/logger')
exports.plugin = require('./lib/plugin')
exports.setPluginModule = exports.plugin.setPluginModule

// Expose stub as both a callable (modern: `const { stub } = require(...)`)
// and as a property (legacy: `fixtures.stub.stub()`, used widely in plugin tests).
const stubMod = require('./lib/stub')
exports.stub = stubMod.stub
exports.stub.stub = stubMod.stub
exports.transaction = require('./lib/transaction')
exports.util_hmailitem = require('./lib/util_hmailitem')

// Named re-exports of the most-used helpers for convenient destructuring:
//   const { callMail, makePlugin, makeConnection, assertDeny } = require('@tarakamail/test-fixtures')
const { callHook, makePlugin, makeConnection, getResult } = exports.helpers
exports.callHook = callHook
exports.makePlugin = makePlugin
exports.makeConnection = makeConnection
exports.getResult = getResult

const {
  callConnect,
  callHelo,
  callEhlo,
  callMail,
  callRcpt,
  callRcptOk,
  callData,
  callDataPost,
  callQueue,
  callQueueOk,
  callDisconnect,
} = exports.hooks
exports.callConnect = callConnect
exports.callHelo = callHelo
exports.callEhlo = callEhlo
exports.callMail = callMail
exports.callRcpt = callRcpt
exports.callRcptOk = callRcptOk
exports.callData = callData
exports.callDataPost = callDataPost
exports.callQueue = callQueue
exports.callQueueOk = callQueueOk
exports.callDisconnect = callDisconnect

const { assertCont, assertOk, assertDeny, assertResult } = exports.assertions
exports.assertCont = assertCont
exports.assertOk = assertOk
exports.assertDeny = assertDeny
exports.assertResult = assertResult


const __cjsDefault = module.exports
export default __cjsDefault
const __cjsNamed0 = __cjsDefault.assertCont
export { __cjsNamed0 as assertCont }
const __cjsNamed1 = __cjsDefault.assertDeny
export { __cjsNamed1 as assertDeny }
const __cjsNamed2 = __cjsDefault.assertOk
export { __cjsNamed2 as assertOk }
const __cjsNamed3 = __cjsDefault.assertResult
export { __cjsNamed3 as assertResult }
const __cjsNamed4 = __cjsDefault.assertions
export { __cjsNamed4 as assertions }
const __cjsNamed5 = __cjsDefault.callConnect
export { __cjsNamed5 as callConnect }
const __cjsNamed6 = __cjsDefault.callData
export { __cjsNamed6 as callData }
const __cjsNamed7 = __cjsDefault.callDataPost
export { __cjsNamed7 as callDataPost }
const __cjsNamed8 = __cjsDefault.callDisconnect
export { __cjsNamed8 as callDisconnect }
const __cjsNamed9 = __cjsDefault.callEhlo
export { __cjsNamed9 as callEhlo }
const __cjsNamed10 = __cjsDefault.callHelo
export { __cjsNamed10 as callHelo }
const __cjsNamed11 = __cjsDefault.callHook
export { __cjsNamed11 as callHook }
const __cjsNamed12 = __cjsDefault.callMail
export { __cjsNamed12 as callMail }
const __cjsNamed13 = __cjsDefault.callQueue
export { __cjsNamed13 as callQueue }
const __cjsNamed14 = __cjsDefault.callQueueOk
export { __cjsNamed14 as callQueueOk }
const __cjsNamed15 = __cjsDefault.callRcpt
export { __cjsNamed15 as callRcpt }
const __cjsNamed16 = __cjsDefault.callRcptOk
export { __cjsNamed16 as callRcptOk }
const __cjsNamed17 = __cjsDefault.connection
export { __cjsNamed17 as connection }
const __cjsNamed18 = __cjsDefault.dns
export { __cjsNamed18 as dns }
const __cjsNamed19 = __cjsDefault.getResult
export { __cjsNamed19 as getResult }
const __cjsNamed20 = __cjsDefault.helpers
export { __cjsNamed20 as helpers }
const __cjsNamed21 = __cjsDefault.hooks
export { __cjsNamed21 as hooks }
const __cjsNamed22 = __cjsDefault.line_socket
export { __cjsNamed22 as line_socket }
const __cjsNamed23 = __cjsDefault.logger
export { __cjsNamed23 as logger }
const __cjsNamed24 = __cjsDefault.makeConnection
export { __cjsNamed24 as makeConnection }
const __cjsNamed25 = __cjsDefault.makePlugin
export { __cjsNamed25 as makePlugin }
const __cjsNamed26 = __cjsDefault.plugin
export { __cjsNamed26 as plugin }
const __cjsNamed27 = __cjsDefault.result_store
export { __cjsNamed27 as result_store }
const __cjsNamed28 = __cjsDefault.results
export { __cjsNamed28 as results }
const __cjsNamed29 = __cjsDefault.stub
export { __cjsNamed29 as stub }
const __cjsNamed30 = __cjsDefault.transaction
export { __cjsNamed30 as transaction }
const __cjsNamed31 = __cjsDefault.util_hmailitem
export { __cjsNamed31 as util_hmailitem }
const __cjsSetPluginModule = __cjsDefault.setPluginModule
export { __cjsSetPluginModule as setPluginModule }
