import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/constants'

import fs from 'node:fs'
import os from 'node:os'


const tempDir = os.tmpdir()

export function hook_queue (next, connection) {
    const txn = connection?.transaction
    if (!txn) return next()

    const file_path = `${tempDir}/mail_${txn.uuid}.eml`
    const ws = fs.createWriteStream(file_path)
    connection.logdebug(this, `Saving to ${file_path}`)
    ws.once('close', () => next(OK))
    connection.transaction.message_stream.pipe(ws)
}

const plugin = { hook_queue }
export default plugin
