
// tarpit

const default_hooks_to_delay = [
    'connect',
    'helo',
    'ehlo',
    'mail',
    'rcpt',
    'rcpt_ok',
    'data',
    'data_post',
    'queue',
    'unrecognized_command',
    'vrfy',
    'noop',
    'rset',
    'quit',
]

export function register () {
    // Register tarpit function last

    const cfg = this.config.get('tarpit.ini')
    const hooks_to_delay = cfg?.main.hooks_to_delay
        ? cfg.main.hooks_to_delay.split(/[\s,;]+/)
        : default_hooks_to_delay

    for (const hook of hooks_to_delay) {
        this.register_hook(hook, 'tarpit')
    }
}

export function tarpit (next, connection) {
    const { transaction } = connection
    if (!transaction) return next()

    let delay = connection.notes.tarpit

    if (!delay) delay = transaction.notes.tarpit

    if (!delay) return next()

    connection.loginfo(this, `tarpitting response for ${delay}s`)
    setTimeout(() => next(), delay * 1000)
}

const plugin = { register, tarpit }
export default plugin
