import { createRequire as __createRequire } from 'node:module'
import { fileURLToPath as __fileURLToPath } from 'node:url'
import { dirname as __pathDirname } from 'node:path'
import * as __cjsImport0 from '@tarakamail/utils'

const __nativeRequire = __createRequire(import.meta.url)
const require = (specifier) => {
  switch (specifier) {
    case '@tarakamail/utils': return __cjsImport0.default ?? __cjsImport0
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
// Plugin which registers mail received to a certain address
// and extracts a From: address from the mail and puts that address
// in the mail_from.blocklist file. You need to be running the
// mail_from.blocklist plugin for this to work fully.

const fs = require('node:fs')
const path = require('node:path')
const utils = require('@tarakamail/utils')

exports.hook_data = (next, connection) => {
    // enable mail body parsing
    connection.transaction.parse_body = true
    next()
}

exports.hook_data_post = function (next, connection) {
    if (!connection?.relaying || !connection?.transaction) return next()

    const recip = (this.config.get('block_me.recipient') || '').toLowerCase()
    const senders = this.config.get('block_me.senders', 'list')

    // Make sure only 1 recipient
    if (connection.transaction.rcpt_to.length != 1) {
        return next()
    }

    // Check recipient is the right one
    if (connection.transaction.rcpt_to[0].address.toLowerCase() != recip) {
        return next()
    }

    // Check sender is in list
    const sender = connection.transaction.mail_from.address
    if (!utils.in_array(sender, senders)) {
        return next(DENY, `You are not allowed to block mail, ${sender}`)
    }

    // Now extract the "From" from the body...
    const to_block = extract_from_line(connection.transaction.body)
    if (!to_block) {
        connection.logerror(this, 'No sender found in email')
        return next()
    }

    connection.loginfo(this, `Blocking new sender: ${to_block}`)

    connection.transaction.notes.block_me = 1

    // add to mail_from.blocklist, in the same config dir the plugin reads from
    const blocklist = path.join(this.config.root_path, 'mail_from.blocklist')
    fs.open(blocklist, 'a', (err, fd) => {
        if (err) {
            connection.logerror(this, `Unable to append to mail_from.blocklist: ${err}`)
            return
        }
        fs.write(fd, `${to_block}\n`, null, 'UTF-8', () => {
            fs.close(fd)
        })
    })

    next()
}

exports.hook_queue = (next, connection) => {
    if (connection.transaction.notes.block_me) {
        // pretend we queued this mail
        return next(OK)
    }

    next()
}

// Example: From: 	Site Tucano Gold <contato@tucanogold.com.br>
function extract_from_line(body) {
    const matches = body.bodytext.match(/\bFrom:[^<\n]*<([^>\n]*)>/)
    if (matches) {
        return matches[1]
    }

    for (let i = 0, l = body.children.length; i < l; i++) {
        const from = extract_from_line(body.children[i])
        if (from) {
            return from
        }
    }

    return null
}


const __cjsDefault = module.exports
export default __cjsDefault
const __cjsNamed0 = __cjsDefault.hook_data
export { __cjsNamed0 as hook_data }
const __cjsNamed1 = __cjsDefault.hook_data_post
export { __cjsNamed1 as hook_data_post }
const __cjsNamed2 = __cjsDefault.hook_queue
export { __cjsNamed2 as hook_queue }
