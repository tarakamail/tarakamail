const fixture = {}
import assertModule from 'node:assert'
import emailAddressmodule from '@tarakamail/email-address'
import testFixturesmodule from '@tarakamail/test-fixtures'


const assert = assertModule

const { Address } = emailAddressmodule
const fixtures = testFixturesmodule

/**
 * Creates a HMailItem instance, which is passed to callback. Reports error on test param if creation fails.
 *
 * @param outbound_context
 * @param options
 * @param callback
 */
fixture.newMockHMailItem = (outboundContext, done, options, callback) => {
    const opts = options || {}
    fixture.createHMailItem(outboundContext, opts, (err, hmail) => {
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
 * @param outbound_context: The context of outbound, e.g. from outbound/index.js
 * @param options
 * @param callback(err, hmail)
 */
fixture.createHMailItem = (outboundContext, options, callback) => {
    const mailFrom = options.mailFrom || 'sender@domain'
    const deliveryDomain = options.deliveryDomain || 'domain'
    const mailRecipients = options.mailRecipients || [new Address('recipient@domain')]

    const conn = fixtures.makeConnection({ withTxn: true })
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
    while ((match = re.exec(contents))) {
        let line = match[1]
        line = line.replace(/\r?\n?$/, '\r\n') // make sure it ends in \r\n
        conn.transaction.addData(Buffer.from(line))
        contents = contents.substring(match[1].length)
        if (contents.length === 0) {
            break
        }
    }
    conn.transaction.messageStream.addLineEnd()

    const hmails = []
    const okPaths = []
    outboundContext.exports
        .processDelivery(okPaths, todo, hmails)
        .then(() => {
            if (hmails.length == 0) {
                callback('No hmail producted')
                return
            }
            for (const hmail of hmails) {
                hmail.hostlist = [deliveryDomain]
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
fixture.playTestSmtpConversation = (hmail, socket, done, playbook, callback) => {
    const testmx = {
        bindHelo: 'haraka.test',
        exchange: 'remote.testhost',
    }
    hmail.tryDeliverHostOnSocket(testmx, 'testhost', 'testport', socket)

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
            if (expected.endTest === true) {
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

export default fixture
