'use strict'

// queue file header data
class TODOItem {
    constructor(domain, recipients, transaction) {
        this.queueTime = Date.now()
        this.domain = domain
        this.rcptTo = recipients
        this.mailFrom = transaction.mailFrom
        this.messageStream = transaction.messageStream
        this.notes = transaction.notes
        this.uuid = transaction.uuid
        this.forceTls = false
    }
}
export default TODOItem
