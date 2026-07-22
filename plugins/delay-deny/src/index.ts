import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'


/*
 ** delay_deny
 **
 ** This plugin delays all pre-DATA 'deny' results until the recipients are sent
 ** and all post-DATA commands until all hook_data_post plugins have run.
 ** This allows relays and authenticated users to bypass pre-DATA rejections.
 */

export function hookDeny (next, connection, params) {
    /* params
     ** [0] = plugin return value (DENY or DENYSOFT)
     ** [1] = plugin return message
     */

    const piName = params[2]
    const piFunction = params[3]
    // var pi_params   = params[4];
    const piHook = params[5]

    const { transaction } = connection

    // Don't delay ourselves...
    if (piName == 'delay_deny') return next()

    // Load config
    const cfg = this.config.get('delay_deny.ini')
    let skip
    let included
    if (cfg.main.includedPlugins) {
        included = cfg.main.includedPlugins.split(/[;, ]+/)
    } else if (cfg.main.excludedPlugins) {
        skip = cfg.main.excludedPlugins.split(/[;, ]+/)
    }

    // 'included' mode: only delay deny plugins in the included list
    if (included?.length) {
        if (
            !included.includes(piName) &&
            !included.includes(`${piName}:${piHook}`) &&
            !included.includes(`${piName}:${piHook}:${piFunction}`)
        ) {
            return next()
        }
    } else if (skip?.length) {
        // 'excluded' mode: delay deny everything except in skip list
        // Skip by <plugin name>
        if (skip.includes(piName)) {
            connection.logdebug(this, `not delaying excluded plugin: ${piName}`)
            return next()
        }
        // Skip by <plugin name>:<hook>
        if (skip.includes(`${piName}:${piHook}`)) {
            connection.logdebug(this, `not delaying excluded hook: ${piHook} in plugin: ${piName}`)
            return next()
        }
        // Skip by <plugin name>:<hook>:<function name>
        if (skip.includes(`${piName}:${piHook}:${piFunction}`)) {
            connection.logdebug(
                this,
                `not delaying excluded function: ${piFunction} on hook: ${piHook} in plugin: ${piName}`,
            )
            return next()
        }
    }

    switch (piHook) {
        // Pre-DATA connection delays
        case 'lookup_rdns':
        case 'connect':
        case 'ehlo':
        case 'helo':
            if (!connection.notes.delayDenyPre) {
                connection.notes.delayDenyPre = []
            }
            connection.notes.delayDenyPre.push(params)
            if (!connection.notes.delayDenyPreFail) {
                connection.notes.delayDenyPreFail = {}
            }
            connection.notes.delayDenyPreFail[piName] = 1
            return next(OK)
        // Pre-DATA transaction delays
        case 'mail':
        case 'rcpt':
        case 'rcpt_ok':
            if (!transaction.notes.delayDenyPre) {
                transaction.notes.delayDenyPre = []
            }
            transaction.notes.delayDenyPre.push(params)
            if (!transaction.notes.delayDenyPreFail) {
                transaction.notes.delayDenyPreFail = {}
            }
            transaction.notes.delayDenyPreFail[piName] = 1
            return next(OK)
        // Post-DATA delays
        case 'data':
        case 'data_post':
        // fall through
        default:
            // No delays
            next()
    }
}

export function hookRcptOk (next, connection) {
    const transaction = connection?.transaction
    if (!transaction) return next()

    // Bypass all pre-DATA deny for AUTH/RELAY
    if (connection.relaying) {
        connection.loginfo(this, 'bypassing all pre-DATA deny: AUTH/RELAY')
        return next()
    }

    // Apply any delayed rejections
    // Check connection level pre-DATA rejections first
    if (connection.notes?.delayDenyPre) {
        for (const params of connection.notes.delayDenyPre) {
            return next(params[0], params[1])
        }
    }

    // Then check transaction level pre-DATA
    if (transaction.notes?.delayDenyPre) {
        for (let i = 0; i < transaction.notes.delayDenyPre.length; i++) {
            const params = transaction.notes.delayDenyPre[i]

            // Remove rejection from the array if it was on the rcpt hooks
            if (params[5] === 'rcpt' || params[5] === 'rcpt_ok') {
                transaction.notes.delayDenyPre.splice(i, 1)
            }

            return next(params[0], params[1])
        }
    }
    next()
}

export const hookData = (next, connection) => {
    const transaction = connection?.transaction
    if (!transaction) return next()

    // Add a header showing all pre-DATA rejections
    const fails = []
    if (connection.notes?.delayDenyPreFail) {
        fails.push.apply(Object.keys(connection.notes.delayDenyPreFail))
    }
    if (transaction.notes?.delayDenyPreFail) {
        fails.push.apply(Object.keys(transaction.notes.delayDenyPreFail))
    }
    if (fails.length) transaction.addHeader('X-Haraka-Fail-Pre', fails.join(' '))

    next()
}

const plugin = { hookData, hookDeny, hookRcptOk }
export default plugin
