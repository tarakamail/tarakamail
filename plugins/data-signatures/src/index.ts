import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/constants'


'use strict'
// Simple string signatures

export const hook_data = (next, connection) => {
    // enable mail body parsing
    if (connection?.transaction) connection.transaction.parse_body = true
    next()
}

export function hook_data_post (next, connection) {
    if (!connection?.transaction) return next()

    const sigs = this.config.get('data.signatures', 'list')

    if (check_sigs(sigs, connection.transaction.body)) {
        return next(DENY, 'Mail matches a known spam signature')
    }
    next()
}

function check_sigs(sigs, body) {
    for (let i = 0, l = sigs.length; i < l; i++) {
        if (body.bodytext.includes(sigs[i])) return 1
    }

    for (let i = 0, l = body.children.length; i < l; i++) {
        if (check_sigs(sigs, body.children[i])) return 1
    }
    return 0
}

const plugin = { hook_data, hook_data_post }
export default plugin
