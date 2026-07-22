import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'

import fs from 'node:fs'
import path from 'node:path'
import utils from '@tarakamail/core/utils'

// Plugin which registers mail received to a certain address
// and extracts a From: address from the mail and puts that address
// in the mail_from.blocklist file. You need to be running the
// mail_from.blocklist plugin for this to work fully.


export const hookData = (next, connection) => {
    // enable mail body parsing
    connection.transaction.parseBody = true
    next()
}

export function hookDataPost (next, connection) {
    if (!connection?.relaying || !connection?.transaction) return next()

    const recip = (this.config.get('block_me.recipient') || '').toLowerCase()
    const senders = this.config.get('block_me.senders', 'list')

    // Make sure only 1 recipient
    if (connection.transaction.rcptTo.length != 1) {
        return next()
    }

    // Check recipient is the right one
    if (connection.transaction.rcptTo[0].address.toLowerCase() != recip) {
        return next()
    }

    // Check sender is in list
    const sender = connection.transaction.mailFrom.address
    if (!utils.inArray(sender, senders)) {
        return next(DENY, `You are not allowed to block mail, ${sender}`)
    }

    // Now extract the "From" from the body...
    const toBlock = extractFromLine(connection.transaction.body)
    if (!toBlock) {
        connection.logerror(this, 'No sender found in email')
        return next()
    }

    connection.loginfo(this, `Blocking new sender: ${toBlock}`)

    connection.transaction.notes.blockMe = 1

    // add to mail_from.blocklist, in the same config dir the plugin reads from
    const blocklist = path.join(this.config.rootPath, 'mail_from.blocklist')
    fs.open(blocklist, 'a', (err, fd) => {
        if (err) {
            connection.logerror(this, `Unable to append to mail_from.blocklist: ${err}`)
            return
        }
        fs.write(fd, `${toBlock}\n`, null, 'UTF-8', () => {
            fs.close(fd)
        })
    })

    next()
}

export const hookQueue = (next, connection) => {
    if (connection.transaction.notes.blockMe) {
        // pretend we queued this mail
        return next(OK)
    }

    next()
}

// Example: From: 	Site Tucano Gold <contato@tucanogold.com.br>
function extractFromLine(body) {
    const matches = body.bodytext.match(/\bFrom:[^<\n]*<([^>\n]*)>/)
    if (matches) {
        return matches[1]
    }

    for (let i = 0, l = body.children.length; i < l; i++) {
        const from = extractFromLine(body.children[i])
        if (from) {
            return from
        }
    }

    return null
}

const plugin = { hookData, hookDataPost, hookQueue }
export default plugin
