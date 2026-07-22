
// record_envelope_addresses

// documentation via: haraka -h plugins/record_envelope_addresses

export const hookRcpt = (next, connection, params) => {
    if (connection?.transaction) {
        connection.transaction.addHeader('X-Envelope-To', params[0].address)
    }
    next()
}

export const hookMail = (next, connection, params) => {
    if (connection?.transaction) {
        connection.transaction.addHeader('X-Envelope-From', params[0].address)
    }
    next()
}

const plugin = { hookMail, hookRcpt }
export default plugin
