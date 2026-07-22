exports.register = function () {
  this.registerHook('rcpt', 'hookRcptEcho')
  this.registerHook('connect', 'connectEcho')
  this.registerHook('helo', 'heloEcho')
  this.registerHook('mail', 'mailEcho')
  this.registerHook('data_post', 'dataPostAsync')
  this.registerHook('queue', 'queueReturnsArray')
}

exports.hookRcptEcho = function (next, connection, params) {
  const [rc, msg] = params ?? []
  next(rc, msg)
}

exports.connectEcho = function (next, connection) {
  connection.notes.lastConnect = true
  next()
}

exports.heloEcho = function (next, connection, host) {
  connection.notes.lastHelo = host
  next()
}

exports.mailEcho = function (next, connection, params) {
  const [addr] = params
  connection.notes.lastMailFrom = addr?.address
  next()
}

exports.dataPostAsync = async function (connection) {
  connection.notes.lastDataPost = true
  return { rc: 902, msg: 'no thanks' }
}

exports.queueReturnsArray = async function (connection) {
  connection.notes.lastQueue = true
  return [903, 'try later']
}
