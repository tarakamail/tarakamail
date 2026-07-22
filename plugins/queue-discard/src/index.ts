
// discard
import constants from '@tarakamail/core/constants'

export function register () {
    this.registerHook('queue', 'discard')
    this.registerHook('queue_outbound', 'discard')
}

export function discard(next, connection) {
    const txn = connection.transaction

    const qWants = txn.notes.get('queue.wants')
    if (qWants && qWants !== 'discard') return next()

    function discard() {
        connection.loginfo('discarding message')
        // Pretend we delivered the message
        return next(constants.ok)
    }

    if (connection.notes.discard) return discard()
    if (txn.notes.discard) return discard()
    if (qWants === 'discard') return discard()
    if (this.allowDiscard) return discard()

    // Allow other queue plugins to deliver
    next()
}

const plugin = { discard, register }
export default plugin
