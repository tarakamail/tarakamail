
// discard
import constants from '@tarakamail/constants'

export function register () {
    this.register_hook('queue', 'discard')
    this.register_hook('queue_outbound', 'discard')
}

export function discard(next, connection) {
    const txn = connection.transaction

    const q_wants = txn.notes.get('queue.wants')
    if (q_wants && q_wants !== 'discard') return next()

    function discard() {
        connection.loginfo('discarding message')
        // Pretend we delivered the message
        return next(constants.ok)
    }

    if (connection.notes.discard) return discard()
    if (txn.notes.discard) return discard()
    if (q_wants === 'discard') return discard()
    if (this.allowDiscard) return discard()

    // Allow other queue plugins to deliver
    next()
}

const plugin = { discard, register }
export default plugin
