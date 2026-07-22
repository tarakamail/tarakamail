import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'


'use strict'
// Base class for plugins that use config/host_list

export function loadHostList () {
    const loweredList = {} // assemble
    const rawList = this.config.get('host_list', 'list', () => {
        this.loadHostList()
    })

    for (const i in rawList) {
        loweredList[rawList[i].toLowerCase()] = true
    }

    this.hostList = loweredList
}

export function loadHostListRegex () {
    this.hostListRegex = this.config.get('host_list_regex', 'list', () => {
        this.loadHostListRegex()
    })

    this.hlRe = new RegExp(`^(?:${this.hostListRegex.join('|')})$`, 'i')
}

export function hookMail (next, connection, params) {
    const txn = connection?.transaction
    if (!txn) return

    const email = params[0].address
    if (!email) {
        txn.results.add(this, { skip: 'mailFrom.null', emit: true })
        return next()
    }

    const domain = params[0].host.toLowerCase()

    const antiSpoof = this.config.get('host_list.anti_spoof') || false

    if (this.inHostList(domain, connection) || this.inHostRegex(domain, connection)) {
        if (antiSpoof && !connection.relaying) {
            txn.results.add(this, { fail: 'mailFrom.antiSpoof' })
            return next(DENY, `Mail from domain '${domain}' is not allowed from your host`)
        }
        txn.results.add(this, { pass: 'mailFrom' })
        txn.notes.localSender = true
        return next()
    }

    txn.results.add(this, { msg: 'mailFrom!local' })
    return next()
}

export function inHostList (domain, connection) {
    this.logdebug(connection, `checking ${domain} in config/host_list`)
    return !!this.hostList[domain]
}

export function inHostRegex (domain, connection) {
    if (!this.hostListRegex) return false
    if (!this.hostListRegex.length) return false

    this.logdebug(connection, `checking ${domain} against config/host_list_regex `)

    return !!this.hlRe.test(domain)
}

const plugin = { hookMail, inHostList, inHostRegex, loadHostList, loadHostListRegex }
export default plugin
