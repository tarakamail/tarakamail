export const hookQueueOutbound = (next, connection) => {
    // if not relaying, don't deliver outbound
    if (!connection?.relaying) return next()

    connection?.server?.outbound?.sendTransEmail(connection?.transaction, next)
}

const plugin = { hookQueueOutbound }
export default plugin
