import { Address } from "@tarakamail/email-address"
import stubConnection from "./connection"
import transaction from "./transaction"
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)

const api = {}

/**
 * Creates a HMailItem instance, which is passed to callback. Reports error on test param if creation fails.
 *
 * @param outbound_context
 * @param test
 * @param options
 * @param callback
 */
api.newMockHMailItem = function (outboundContext, test, options, callback) {
  const opts = options || {}
  api.createHMailItem(outboundContext, opts, function (err, hmail) {
    if (err) {
      test.ok(false, `Could not create HMailItem: ${err}`)
      test.done()
      return
    }
    if (!hmail.todo) {
      hmail.once('ready', function () {
        process.nextTick(function () {
          callback(hmail)
        })
      })
    } else {
      callback(hmail)
    }
  })
}

/**
 * Creates a test HMailItem instance
 *
 * @param outbound_context: The context of the outbound.js, e.g. from
          require('nodeunit').utils.sandbox('outbound.js')
 * @param options
 * @param callback(err, hmail)
 */
api.createHMailItem = function (outboundContext, options, callback) {
  const mailFrom = options.mailFrom || 'sender@domain'
  const deliveryDomain = options.deliveryDomain || 'domain'
  const mailRecipients = options.mailRecipients || [new Address('recipient@domain')]

  const conn = stubConnection.createConnection()
  conn.transaction = transaction.createTransaction('someuuid')
  conn.transaction.mailFrom = new Address(mailFrom)

  const todo = new outboundContext.TODOItem(deliveryDomain, mailRecipients, conn.transaction)
  todo.uuid = `${todo.uuid}.1`

  let contents = [
    `From: ${mailFrom}`,
    `To: ${mailRecipients.join(', ')}`,
    'MIME-Version: 1.0',
    'Content-type: text/plain; charset=us-ascii',
    'Subject: Some subject here',
    '',
    'Some email body here',
    '',
  ].join('\n')
  let match
  const re = /^([^\n]*\n?)/
  /*eslint no-cond-assign: "off" */
  while ((match = re.exec(contents))) {
    let line = match[1]
    line = line.replace(/\r?\n?$/, '\r\n') // make sure it ends in \r\n
    conn.transaction.addData(Buffer.from(line))
    contents = contents.substr(match[1].length)
    if (contents.length === 0) {
      break
    }
  }
  conn.transaction.messageStream.addLineEnd()

  const hmails = []
  const okPaths = []
  outboundContext.api.processDelivery(okPaths, todo, hmails, function (err) {
    if (err) {
      callback(`process_delivery error: ${err}`)
      return
    }
    if (hmails.length === 0) {
      callback('No hmail producted')
      return
    }
    for (let j = 0; j < hmails.length; j++) {
      const hmail = hmails[j]
      hmail.hostlist = [deliveryDomain]
      callback(null, hmail)
    }
  })
}

/**
 * runs a socket.write
 * @param socket
 * @param test
 * @param playbook
 */
api.playTestSmtpConversation = function (hmail, socket, test, playbook, callback) {
  const testmx = {
    bindHelo: 'haraka.test',
    exchange: 'remote.testhost',
  }
  hmail.tryDeliverHostOnSocket(testmx, 'testhost', 'testport', socket)

  socket.write = function (line) {
    //console.log('MockSocket.write(' + line.replace(/\n/, '\\n').replace(/\r/, '\\r') + ')');
    if (playbook.length === 0) {
      test.ok(false, 'missing next playbook entry')
      test.done()
      return
    }
    let expected
    while (false != (expected = getNextEntryFromPlaybook('haraka', playbook))) {
      if (typeof expected.test === 'function') {
        test.ok(expected.test(line), expected.description || `Expected that line works with func: ${expected.test}`)
      } else {
        test.equals(`${expected.test}\r\n`, line, expected.description || `Expected that line equals: ${expected.test}`)
      }
      if (expected.endTest === true) {
        setTimeout(function () {
          callback()
        }, 0)
        return
      }
    }
    setTimeout(function () {
      let nextMessageFromServer
      while (false !== (nextMessageFromServer = getNextEntryFromPlaybook('remote', playbook))) {
        socket.emit('line', `${nextMessageFromServer.line}\r\n`)
      }
    }, 0)
  }

  const welcome = getNextEntryFromPlaybook('remote', playbook)
  socket.emit('line', welcome.line)
}

function getNextEntryFromPlaybook(ofType, playbook) {
  if (playbook.length === 0) return false

  if (playbook[0].from === ofType) {
    const entry = playbook.shift()
    return entry
  }
  return false
}

export default api
export const createHMailItem = api.createHMailItem
export const newMockHMailItem = api.newMockHMailItem
export const playTestSmtpConversation = api.playTestSmtpConversation
