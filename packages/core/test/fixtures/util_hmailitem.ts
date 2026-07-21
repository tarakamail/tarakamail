import { createRequire as __createRequire } from 'node:module'
import { fileURLToPath as __fileURLToPath } from 'node:url'
import { dirname as __pathDirname } from 'node:path'
import * as __cjsImport0 from '@tarakamail/email-address'
import * as __cjsImport1 from '@tarakamail/test-fixtures'

const __nativeRequire = __createRequire(import.meta.url)
const require = (specifier) => {
  switch (specifier) {
    case '@tarakamail/email-address': return __cjsImport0.default ?? __cjsImport0
    case '@tarakamail/test-fixtures': return __cjsImport1.default ?? __cjsImport1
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

const assert = require('node:assert')

const { Address } = require('@tarakamail/email-address')
const fixtures = require('@tarakamail/test-fixtures')

/**
 * Creates a HMailItem instance, which is passed to callback. Reports error on test param if creation fails.
 *
 * @param outbound_context
 * @param options
 * @param callback
 */
exports.newMockHMailItem = (outbound_context, done, options, callback) => {
    const opts = options || {}
    exports.createHMailItem(outbound_context, opts, (err, hmail) => {
        if (err) {
            assert.ok(false, `Could not create HMailItem: ${err}`)
            done()
            return
        }
        if (!hmail.todo) {
            hmail.once('ready', () => {
                setImmediate(() => {
                    callback(hmail)
                })
            })
        } else {
            callback(hmail)
        }
    })
}

/**
 * Creates a HMailItem instance for testing purpose
 *
 * @param outbound_context: The context of outbound, e.g. from require('outbound/index.js')
 * @param options
 * @param callback(err, hmail)
 */
exports.createHMailItem = (outbound_context, options, callback) => {
    const mail_from = options.mail_from || 'sender@domain'
    const delivery_domain = options.delivery_domain || 'domain'
    const mail_recipients = options.mail_recipients || [new Address('recipient@domain')]

    const conn = fixtures.makeConnection({ withTxn: true })
    conn.transaction.mail_from = new Address(mail_from)

    const todo = new outbound_context.TODOItem(delivery_domain, mail_recipients, conn.transaction)
    todo.uuid = `${todo.uuid}.1`

    let contents = [
        `From: ${mail_from}`,
        `To: ${mail_recipients.join(', ')}`,
        'MIME-Version: 1.0',
        'Content-type: text/plain; charset=us-ascii',
        'Subject: Some subject here',
        '',
        'Some email body here',
        '',
    ].join('\n')
    let match
    const re = /^([^\n]*\n?)/
    while ((match = re.exec(contents))) {
        let line = match[1]
        line = line.replace(/\r?\n?$/, '\r\n') // make sure it ends in \r\n
        conn.transaction.add_data(Buffer.from(line))
        contents = contents.substring(match[1].length)
        if (contents.length === 0) {
            break
        }
    }
    conn.transaction.message_stream.add_line_end()

    const hmails = []
    const ok_paths = []
    outbound_context.exports
        .process_delivery(ok_paths, todo, hmails)
        .then(() => {
            if (hmails.length == 0) {
                callback('No hmail producted')
                return
            }
            for (const hmail of hmails) {
                hmail.hostlist = [delivery_domain]
                callback(null, hmail)
            }
        })
        .catch((err) => {
            callback(`process_delivery error: ${err}`)
        })
}

/**
 * runs a socket.write
 * @param socket
 * @param test
 * @param playbook
 */
exports.playTestSmtpConversation = (hmail, socket, done, playbook, callback) => {
    const testmx = {
        bind_helo: 'haraka.test',
        exchange: 'remote.testhost',
    }
    hmail.try_deliver_host_on_socket(testmx, 'testhost', 'testport', socket)

    socket.write = (line) => {
        //console.log('MockSocket.write(' + line.replace(/\n/, '\\n').replace(/\r/, '\\r') + ')');
        if (playbook.length == 0) {
            assert.ok(false, 'missing next playbook entry')
            done()
            return
        }
        let expected
        while (false != (expected = getNextEntryFromPlaybook('haraka', playbook))) {
            if (typeof expected.test === 'function') {
                assert.ok(
                    expected.test(line),
                    expected.description || `Expected that line works with func: ${expected.test}`,
                )
            } else {
                assert.equal(
                    `${expected.test}\r\n`,
                    line,
                    expected.description || `Expected that line equals: ${expected.test}`,
                )
            }
            if (expected.end_test === true) {
                setTimeout(() => {
                    callback()
                }, 0)
                return
            }
        }
        setTimeout(() => {
            let nextMessageFromServer
            while (false != (nextMessageFromServer = getNextEntryFromPlaybook('remote', playbook))) {
                socket.emit('line', `${nextMessageFromServer.line}\r\n`)
            }
        }, 0)
    }

    const welcome = getNextEntryFromPlaybook('remote', playbook)
    socket.emit('line', welcome.line)
}

function getNextEntryFromPlaybook(ofType, playbook) {
    if (playbook.length == 0) {
        return false
    }
    if (playbook[0].from == ofType) {
        return playbook.shift()
    }
    return false
}


const __cjsDefault = module.exports
export default __cjsDefault
const __cjsNamed0 = __cjsDefault.createHMailItem
export { __cjsNamed0 as createHMailItem }
const __cjsNamed1 = __cjsDefault.newMockHMailItem
export { __cjsNamed1 as newMockHMailItem }
const __cjsNamed2 = __cjsDefault.playTestSmtpConversation
export { __cjsNamed2 as playTestSmtpConversation }
