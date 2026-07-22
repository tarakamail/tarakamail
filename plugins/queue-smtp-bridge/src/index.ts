import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'


// Bridge to an SMTP server
// Overrides the MX and sets the same AUTH user and password

export function register () {
    this.loadFlatIni()
}

export function loadFlatIni () {
    this.cfg = this.config.get('smtp_bridge.ini', () => {
        this.loadFlatIni()
    })
}

export const hookDataPost = (next, connection) => {
    const txn = connection?.transaction
    if (!txn) return next()

    // Copy auth notes to transaction notes so they're available in hmail.todo.notes
    txn.notes.authUser = connection.notes.authUser
    txn.notes.authPasswd = connection.notes.authPasswd
    return next()
}

export function hookGetMx (next, hmail) {
    let priority = 10
    if (this.cfg.main.priority) {
        priority = this.cfg.main.priority
    }
    let authType = null
    if (this.cfg.main.authType) {
        authType = this.cfg.main.authType
    }
    let port = null
    if (this.cfg.main.port) {
        port = this.cfg.main.port
    }
    return next(OK, {
        priority,
        exchange: this.cfg.main.host,
        port,
        authType: authType,
        authUser: hmail.todo.notes.authUser,
        authPass: hmail.todo.notes.authPasswd,
    })
}

const plugin = { hookDataPost, hookGetMx, loadFlatIni, register }
export default plugin
