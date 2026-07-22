import stubMod from "./lib/stub"
import results from '@tarakamail/core/results'
import connection from './lib/connection'
import dns from './lib/dns'
import helpers from './lib/helpers'
import hooks from './lib/hooks'
import assertions from './lib/assertions'
import lineSocket from './lib/line-socket'
import logger from './lib/logger'
import plugin from './lib/plugin'
import { createPluginManager, createPluginTestHarness } from './lib/plugin'
import transaction from './lib/transaction'
import utilHmailitem from './lib/util-hmail-item'
import redis from './lib/redis'

const api = {}

api.results = results
api.resultStore = api.results

api.connection = connection
api.dns = dns
api.helpers = helpers
api.hooks = hooks
api.assertions = assertions
api.lineSocket = lineSocket
api.logger = logger
api.plugin = plugin
api.setPluginModule = api.plugin.setPluginModule
api.setPluginRoot = api.plugin.setPluginRoot
api.createPluginManager = createPluginManager
api.createPluginTestHarness = createPluginTestHarness

// Expose stub as both a callable (modern: `const { stub } = require(...)`)
// and as a property (legacy: `fixtures.stub.stub()`, used widely in plugin tests).
api.stub = stubMod.stub
api.stub.stub = stubMod.stub
api.transaction = transaction
api.utilHmailitem = utilHmailitem
api.redis = redis

// Named re-api of the most-used helpers for convenient destructuring:
//   const { callMail, makePlugin, makeConnection, assertDeny } = require('@tarakamail/test-fixtures')
const { callHook, makePlugin, makeConnection, getResult } = api.helpers
api.callHook = callHook
api.makePlugin = makePlugin
api.makeConnection = makeConnection
api.getResult = getResult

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
} = api.hooks
api.callConnect = callConnect
api.callHelo = callHelo
api.callEhlo = callEhlo
api.callMail = callMail
api.callRcpt = callRcpt
api.callRcptOk = callRcptOk
api.callData = callData
api.callDataPost = callDataPost
api.callQueue = callQueue
api.callQueueOk = callQueueOk
api.callDisconnect = callDisconnect

const { assertCont, assertOk, assertDeny, assertResult } = api.assertions
api.assertCont = assertCont
api.assertOk = assertOk
api.assertDeny = assertDeny
api.assertResult = assertResult

export default api
export { assertCont, assertDeny, assertOk, assertResult }
export { assertions }
export {
  callConnect,
  callData,
  callDataPost,
  callDisconnect,
  callEhlo,
  callHelo,
  callHook,
  callMail,
  callQueue,
  callQueueOk,
  callRcpt,
  callRcptOk,
}
export { connection, dns }
export { getResult }
export { helpers, hooks, lineSocket, logger }
export { makeConnection, makePlugin }
export { plugin }
export { createPluginManager, createPluginTestHarness }
export const resultStore = api.resultStore
export { results }
export { createRedisTestServer } from './lib/redis'
export { createLdapTestServer } from './lib/ldap'
export { redis }
export const stub = api.stub
export { transaction, utilHmailitem }
