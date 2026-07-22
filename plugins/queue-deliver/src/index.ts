import outbound from '@tarakamail/core/outbound'

// This plugin is entirely redundant. The core will queue outbound mails
// automatically just like this. It is kept here for backwards compatibility
// purposes only.


export const hookQueueOutbound = (next, connection) => {
    // if not relaying, don't deliver outbound
    if (!connection?.relaying) return next()

    outbound.sendTransEmail(connection?.transaction, next)
}

const plugin = { hookQueueOutbound }
export default plugin
