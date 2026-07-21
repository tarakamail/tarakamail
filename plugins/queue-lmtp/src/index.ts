import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/constants'

//queue/lmtp

'use strict'

let outbound

export function register () {
    this.load_lmtp_ini()
    outbound = this.haraka_require('outbound')
}

export function load_lmtp_ini () {
    this.cfg = this.config.get('lmtp.ini', () => {
        this.load_lmtp_ini()
    })
}

export function hook_get_mx (next, hmail, domain) {
    if (!hmail.todo.notes.using_lmtp) return next()

    const section = this.cfg[domain] || this.cfg.main

    const mx = {
        using_lmtp: true,
        priority: 0,
        exchange: section.host ?? '127.0.0.1',
        port: section.port ?? 24,
    }

    if (section.path) mx.path = section.path

    next(OK, mx)
}

export const hook_queue = (next, connection) => {
    const txn = connection?.transaction
    if (!txn) return next()

    const q_wants = txn.notes.get('queue.wants')

    if (q_wants && q_wants !== 'lmtp') return next()

    txn.notes.using_lmtp = true
    outbound.send_trans_email(txn, next)
}

const plugin = { hook_get_mx, hook_queue, load_lmtp_ini, register }
export default plugin
