import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'


'use strict'
// Simple string signatures

export const hookData = (next, connection) => {
    // enable mail body parsing
    if (connection?.transaction) connection.transaction.parseBody = true
    next()
}

export function hookDataPost (next, connection) {
    if (!connection?.transaction) return next()

    const sigs = this.config.get('data.signatures', 'list')

    if (checkSigs(sigs, connection.transaction.body)) {
        return next(DENY, 'Mail matches a known spam signature')
    }
    next()
}

function checkSigs(sigs, body) {
    for (let i = 0, l = sigs.length; i < l; i++) {
        if (body.bodytext.includes(sigs[i])) return 1
    }

    for (let i = 0, l = body.children.length; i < l; i++) {
        if (checkSigs(sigs, body.children[i])) return 1
    }
    return 0
}

const plugin = { hookData, hookDataPost }
export default plugin
