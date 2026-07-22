import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'

import childproc from 'node:child_process'
import fs from 'node:fs'

// Queue to qmail-queue


export function register () {
    this.queueExec = this.config.get('qmail-queue.path') || '/var/qmail/bin/qmail-queue'
    if (!fs.existsSync(this.queueExec)) {
        throw new Error(`Cannot find qmail-queue binary (${this.queueExec})`)
    }

    this.loadQmailQueueIni()

    if (this.cfg.main.enableOutbound) {
        this.registerHook('queue_outbound', 'hook_queue')
    }
}

export function loadQmailQueueIni () {
    this.cfg = this.config.get(
        'qmail-queue.ini',
        {
            booleans: ['+main.enable_outbound'],
        },
        () => {
            this.loadQmailQueueIni()
        },
    )
}

// qmail-queue envelope: F<sender>\0 (T<rcpt>\0)* \0
// Built dynamically, sized to exactly the bytes needed.
//   doesn't emit zero padding after the terminating NUL.
//   encodes non-ASCII (SMTPUTF8) addresses correctly
export function buildEnvelope (transaction) {
    const NUL = Buffer.from([0])
    const parts = [Buffer.from('F'), Buffer.from(transaction.mailFrom.address), NUL]
    for (const rcpt of transaction.rcptTo) {
        parts.push(Buffer.from('T'), Buffer.from(rcpt.address), NUL)
    }
    parts.push(NUL)
    return Buffer.concat(parts)
}

export function hookQueue (next, connection) {
    const plugin = this

    const txn = connection?.transaction
    if (!txn) return next()

    const qWants = txn.notes.get('queue.wants')
    if (qWants && qWants !== 'qmail-queue') return next()

    const qmailQueue = childproc.spawn(
        this.queueExec, // process name
        [], // arguments
        { stdio: ['pipe', 'pipe', process.stderr] },
    )

    qmailQueue.on('exit', function finished(code) {
        if (code !== 0) {
            connection.logerror(plugin, `Unable to queue message to qmail-queue: ${code}`)
            next()
        } else {
            next(OK, 'Queued!')
        }
    })

    connection.transaction.messageStream.pipe(qmailQueue.stdin, {
        lineEndings: '\n',
    })

    qmailQueue.stdin.on('close', () => {
        if (!connection?.transaction) {
            plugin.logerror('Transaction went away while delivering mail to qmail-queue')
            try {
                qmailQueue.stdout.end()
            } catch (err) {
                if (err.code !== 'ENOTCONN') {
                    // Ignore ENOTCONN and re throw anything else
                    throw err
                }
            }

            connection.results.add(plugin, { err: 'dead sender' })
            return
        }
        plugin.loginfo('Message Stream sent to qmail. Now sending envelope')
        const buf = plugin.buildEnvelope(connection.transaction)
        qmailQueue.stdout.on('error', () => {}) // stdout throws an error on close
        qmailQueue.stdout.end(buf)
    })
}

const plugin = { buildEnvelope, hookQueue, loadQmailQueueIni, register }
export default plugin
