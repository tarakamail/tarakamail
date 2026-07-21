const api = {}
import promisesModule from 'node:fs/promises'
import pathModule from 'node:path'
import email_addressModule from '@tarakamail/email-address'
import configModule from '@tarakamail/config'
import constantsModule from '@tarakamail/constants'
import net_utilsModule from '@tarakamail/net-utils'
import utilsModule from '@tarakamail/utils'
import resultsModule from '@tarakamail/results'
import loggerModule from '../logger'
import transactionModule from '../transaction'
import pluginsModule from '../plugins'
import configModule2 from './config'
import queueModule from './queue'
import { createOutboundQueue } from './queue'
import hmailModule from './hmail'
import todoModule from './todo'
import qfileModule from './qfile'


const fs = promisesModule
const path = pathModule

const { Address } = email_addressModule
const config = configModule
const constants = constantsModule
const net_utils = net_utilsModule
const utils = utilsModule
const ResultStore = resultsModule

const logger = loggerModule
const trans = transactionModule
const plugins = pluginsModule
const FsyncWriteStream = utils.FsyncWriteStream

const obc = configModule2
const queuelib = queueModule
const HMailItem = hmailModule
HMailItem.set_outbound(api)
const TODOItem = todoModule
const _qfile = (api.qfile = qfileModule)

const { queue_dir, temp_fail_queue, delivery_queue } = queuelib

const smtp_ini = config.get('smtp.ini', {
    booleans: ['+headers.add_received'],
})

api.temp_fail_queue = temp_fail_queue
api.delivery_queue = delivery_queue

api.name = 'outbound'
api.net_utils = net_utils
api.config = config

const qlfns = [
    'get_stats',
    'list_queue',
    'stat_queue',
    'scan_queue_pids',
    'flush_queue',
    'load_pid_queue',
    'ensure_queue_dir',
    'init_queue',
    'stats',
]
for (const n of qlfns) {
    api[n] = queuelib[n]
}

async function handleProcessMessage(runtime, msg) {
    if (!msg.event) return

    try {
        if (msg.event === 'outbound.load_pid_queue') {
            await runtime.load_pid_queue(msg.data)
            return
        }
        if (msg.event === 'outbound.flush_queue') {
            await runtime.flush_queue(msg.domain, runtime.platform.pid)
            return
        }
        if (msg.event === 'outbound.shutdown') {
            logger.info(api, 'Shutting down temp fail queue')
            runtime.temp_fail_queue.shutdown()
            return
        }
        // ignores the message
    } catch (err) {
        logger.error(api, err)
        return
    }
}

api.send_email = function (from, to, contents, next, options = {}) {
    const dot_stuffed = options.dot_stuffed ?? false
    const notes = options.notes ?? null
    const origin = options.origin ?? api

    logger.info('Sending email via params', origin)

    const transaction = trans.createTransaction(null, smtp_ini)

    logger.info(`Created transaction: ${transaction.uuid}`, origin)

    // Adding notes passed as parameter
    if (notes) transaction.notes = notes

    // set MAIL FROM address, and parse if it's not an Address object
    if (from instanceof Address) {
        transaction.mail_from = from
    } else {
        try {
            from = new Address(from)
        } catch (err) {
            return next(constants.deny, `Malformed from: ${err}`)
        }
        transaction.mail_from = from
    }

    // Make sure to is an array
    if (!Array.isArray(to)) to = [to]

    if (to.length === 0) {
        return next(constants.deny, 'No recipients for email')
    }

    // Set RCPT TO's, and parse each if it's not an Address object.
    for (let i = 0, l = to.length; i < l; i++) {
        if (!(to[i] instanceof Address)) {
            try {
                to[i] = new Address(to[i])
            } catch (err) {
                return next(constants.deny, `Malformed to address (${to[i]}): ${err}`)
            }
        }
    }

    transaction.rcpt_to = to

    // Set data_lines to lines in contents
    if (typeof contents == 'string') {
        let match
        while ((match = utils.line_regexp.exec(contents))) {
            let line = match[1]
            line = line.replace(/\r?\n?$/, '\r\n') // make sure it ends in \r\n
            if (dot_stuffed === false && line.length >= 3 && line.substring(0, 1) === '.') {
                line = `.${line}`
            }
            transaction.add_data(Buffer.from(line))
            contents = contents.substring(match[1].length)
            if (contents.length === 0) {
                break
            }
        }
    } else {
        // Assume a stream
        return stream_line_reader(contents, transaction, (err) => {
            if (err) {
                return next(constants.denysoft, `Error from stream line reader: ${err}`)
            }
            api.send_trans_email(transaction, next)
        })
    }

    transaction.message_stream.add_line_end()

    // Allow for the removal of Message-Id and/or Date headers which
    // is useful when resending mail from a quarantine.
    if (options.remove_msgid) {
        transaction.remove_header('Message-Id')
    }
    if (options.remove_date) {
        transaction.remove_header('Date')
    }

    this.send_trans_email(transaction, next)
}

function stream_line_reader(stream, transaction, cb) {
    let current_data = ''
    function process_data(data) {
        current_data += data.toString()
        let results
        while ((results = utils.line_regexp.exec(current_data))) {
            const this_line = results[1]
            current_data = current_data.slice(this_line.length)
            if (!(current_data.length || this_line.length)) {
                return
            }
            transaction.add_data(Buffer.from(this_line))
        }
    }

    function process_end() {
        if (current_data.length) {
            transaction.add_data(Buffer.from(current_data))
        }
        current_data = ''
        transaction.message_stream.add_line_end()
        cb()
    }

    stream.on('data', process_data)
    stream.once('end', process_end)
    stream.once('error', cb)
}

function get_deliveries(transaction) {
    const deliveries = []

    if (obc.cfg.always_split) {
        logger.debug(api, 'always split')
        for (const rcpt of transaction.rcpt_to) {
            deliveries.push({ domain: rcpt.host, rcpts: [rcpt] })
        }
        return deliveries
    }

    // First get each domain
    const recips = {}
    for (const rcpt of transaction.rcpt_to) {
        const domain = rcpt.host
        if (!recips[domain]) {
            recips[domain] = []
        }
        recips[domain].push(rcpt)
    }
    for (const domain of Object.keys(recips)) {
        deliveries.push({ domain, rcpts: recips[domain] })
    }
    return deliveries
}

api.send_trans_email = function (transaction, next) {
    // add potentially missing headers
    if (!transaction.header.get_all('Message-Id').length) {
        logger.info(api, 'Adding missing Message-Id header')
        transaction.add_header('Message-Id', `<${transaction.uuid}@${net_utils.get_primary_host_name()}>`)
    }
    if (transaction.header.get('Message-Id') === '<>') {
        logger.info(api, 'Replacing empty Message-Id header')
        transaction.remove_header('Message-Id')
        transaction.add_header('Message-Id', `<${transaction.uuid}@${net_utils.get_primary_host_name()}>`)
    }
    if (!transaction.header.get_all('Date').length) {
        logger.info(api, 'Adding missing Date header')
        transaction.add_header('Date', utils.date_to_str(new Date()))
    }

    if (obc.cfg.received_header !== 'disabled') {
        transaction.add_leading_header('Received', `(${obc.cfg.received_header}); ${utils.date_to_str(new Date())}`)
    }

    const connection = { transaction }

    logger.add_log_methods(connection)
    if (!transaction.results) {
        logger.debug(api, 'adding results store')
        transaction.results = new ResultStore(connection)
    }

    connection.pre_send_trans_email_respond = async () => {
        const deliveries = get_deliveries(transaction)
        const hmails = []
        const ok_paths = []

        let todo_index = 1

        // See haraka/Haraka#3551
        await new Promise((resolve) => setImmediate(resolve))

        try {
            for (const deliv of deliveries) {
                const todo = new TODOItem(deliv.domain, deliv.rcpts, transaction)
                todo.uuid = `${todo.uuid}.${todo_index}`
                todo_index++
                await this.process_delivery(ok_paths, todo, hmails)
            }
        } catch (err) {
            for (let i = 0, l = ok_paths.length; i < l; i++) {
                await fs.unlink(ok_paths[i]).catch(() => {})
            }
            transaction.results.add({ name: 'outbound' }, { err })
            if (next) next(constants.denysoft, err)
            return
        }

        for (const hmail of hmails) {
            this.delivery_queue.push(hmail)
        }

        transaction.results.add({ name: 'outbound' }, { pass: 'queued' })
        if (next) next(constants.ok, `Message Queued (${transaction.uuid})`)
    }

    plugins.run_hooks('pre_send_trans_email', connection)
}

api.process_delivery = function (ok_paths, todo, hmails) {
    return new Promise((resolve, reject) => {
        logger.info(api, `Transaction delivery for domain: ${todo.domain}`)
        const fname = _qfile.name()
        const tmp_path = path.join(this.queue_dir, `${_qfile.platformDOT}${fname}`)
        const ws = new FsyncWriteStream(tmp_path, {
            flags: constants.WRITE_EXCL,
        })

        ws.on('close', async () => {
            const dest_path = path.join(this.queue_dir, fname)
            try {
                await fs.rename(tmp_path, dest_path)
                hmails.push(new HMailItem(fname, dest_path, todo.notes, this.queue, this))
                ok_paths.push(dest_path)
                resolve()
            } catch (err) {
                logger.error(api, `Unable to rename tmp file: ${err}`)
                await fs.unlink(tmp_path).catch(() => {})
                reject('Queue error')
            }
        })

        ws.on('error', async (err) => {
            logger.error(api, `Unable to write queue file (${fname}): ${err}`)
            ws.destroy()
            await fs.unlink(tmp_path).catch(() => {})
            reject('Queueing failed')
        })

        this.build_todo(todo, ws, () => {
            todo.message_stream.pipe(ws, {
                dot_stuffed: false,
            })
        })
    })
}

api.build_todo = (todo, ws, write_more) => {
    const todo_str = `\n${JSON.stringify(todo, exclude_from_json, '\t')}\n`
    const todo_len = Buffer.byteLength(todo_str)

    const buf = Buffer.alloc(4 + todo_len)
    buf.writeUInt32BE(todo_len, 0)
    buf.write(todo_str, 4)

    const continue_writing = ws.write(buf)
    if (continue_writing) {
        process.nextTick(write_more)
        return
    }

    ws.once('drain', write_more)
}

// Replacer function to exclude items from the queue file header
function exclude_from_json(key, value) {
    switch (key) {
        case 'message_stream':
            return undefined
        default:
            return value
    }
}

// exported for testability
api.TODOItem = TODOItem

api.HMailItem = HMailItem

export function createOutboundRuntime(options) {
    const queue = options?.queue ?? createOutboundQueue({ queueDir: options?.queueDir })
    const platform = options?.platform ?? process
    const runtime = Object.assign(Object.create(api), {
        queue,
        queue_dir: queue.queue_dir,
        temp_fail_queue: queue.temp_fail_queue,
        platform,
        delivery_queue: queue.delivery_queue,
        _started: false,
    })
    queue.outbound = runtime
    for (const name of qlfns) runtime[name] = queue[name].bind(queue)
    runtime._messageListener = (message) => handleProcessMessage(runtime, message)
    runtime.start = () => {
        if (runtime._started) return runtime
        platform.on?.('message', runtime._messageListener)
        runtime._started = true
        return runtime
    }
    runtime.close = () => {
        if (!runtime._started) return
        platform.off?.('message', runtime._messageListener)
        runtime.temp_fail_queue.shutdown()
        runtime._started = false
    }
    return runtime
}

export default api
const exported_temp_fail_queue = api.temp_fail_queue
export { exported_temp_fail_queue as temp_fail_queue }
const exported_delivery_queue = api.delivery_queue
export { exported_delivery_queue as delivery_queue }
const exported_name = api.name
export { exported_name as name }
const exported_net_utils = api.net_utils
export { exported_net_utils as net_utils }
const exported_config = api.config
export { exported_config as config }
const exported_qfile = api.qfile
export { exported_qfile as qfile }
const exported_send_email = api.send_email
export { exported_send_email as send_email }
const exported_send_trans_email = api.send_trans_email
export { exported_send_trans_email as send_trans_email }
const exported_process_delivery = api.process_delivery
export { exported_process_delivery as process_delivery }
const exported_build_todo = api.build_todo
export { exported_build_todo as build_todo }
const exported_TODOItem = api.TODOItem
export { exported_TODOItem as TODOItem }
const exported_HMailItem = api.HMailItem
export { exported_HMailItem as HMailItem }
