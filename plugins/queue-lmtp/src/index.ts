import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'

//queue/lmtp

'use strict'

let outbound

export function register () {
    this.loadLmtpIni()
    outbound = this.harakaRequire('outbound')
}

export function loadLmtpIni () {
    this.cfg = this.config.get('lmtp.ini', () => {
        this.loadLmtpIni()
    })
}

export function hookGetMx (next, hmail, domain) {
    if (!hmail.todo.notes.usingLmtp) return next()

    const section = this.cfg[domain] || this.cfg.main

    const mx = {
        usingLmtp: true,
        priority: 0,
        exchange: section.host ?? '127.0.0.1',
        port: section.port ?? 24,
    }

    if (section.path) mx.path = section.path

    next(OK, mx)
}

export const hookQueue = (next, connection) => {
    const txn = connection?.transaction
    if (!txn) return next()

    const qWants = txn.notes.get('queue.wants')

    if (qWants && qWants !== 'lmtp') return next()

    txn.notes.usingLmtp = true
    outbound.sendTransEmail(txn, next)
}

const plugin = { hookGetMx, hookQueue, loadLmtpIni, register }
export default plugin
