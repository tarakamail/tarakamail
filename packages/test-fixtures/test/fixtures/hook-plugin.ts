import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'
const api = {}

api.register = function () {
  this.registerHook('rcpt', 'hook_rcpt_echo')
  this.registerHook('connect', 'connect_echo')
  this.registerHook('helo', 'helo_echo')
  this.registerHook('mail', 'mail_echo')
  this.registerHook('data_post', 'data_post_async')
  this.registerHook('queue', 'queue_returns_array')
}

// 3.x callback-style: echoes params back via next(rc, msg).
api.hookRcptEcho = function (next, connection, params) {
  const [rc, msg] = params ?? []
  next(rc, msg)
}

api.connectEcho = function (next, connection) {
  connection.notes.lastConnect = true
  next()
}

api.heloEcho = function (next, connection, host) {
  connection.notes.lastHelo = host
  next()
}

api.mailEcho = function (next, connection, params) {
  const [addr] = params
  connection.notes.lastMailFrom = addr?.address
  next()
}

// 4.0-style async returning an object.
api.dataPostAsync = async function (connection) {
  connection.notes.lastDataPost = true
  return { rc: 902 /* DENY */, msg: 'no thanks' }
}

// 4.0-style async returning an [rc, msg] tuple.
api.queueReturnsArray = async function (connection) {
  connection.notes.lastQueue = true
  return [903 /* DENYSOFT */, 'try later']
}
