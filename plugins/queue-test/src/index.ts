import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'

import fs from 'node:fs'
import os from 'node:os'


const tempDir = os.tmpdir()

export function hookQueue (next, connection) {
    const txn = connection?.transaction
    if (!txn) return next()

    const filePath = `${tempDir}/mail_${txn.uuid}.eml`
    const ws = fs.createWriteStream(filePath)
    connection.logdebug(this, `Saving to ${filePath}`)
    ws.once('close', () => next(OK))
    connection.transaction.messageStream.pipe(ws)
}

const plugin = { hookQueue }
export default plugin
