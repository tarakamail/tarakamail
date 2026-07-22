const api = {}
import promisesModule from 'node:fs/promises'
import pathModule from 'node:path'
import emailAddressmodule from '@tarakamail/core/address'
import configModule from '@tarakamail/config'
import constantsModule from '@tarakamail/core/constants'
import netUtilsmodule from '@tarakamail/core/net'
import utilsModule from '@tarakamail/core/utils'
import resultsModule from '@tarakamail/core/results'
import loggerModule from '@tarakamail/core/logger'
import transactionModule from '@tarakamail/core/transaction'
import pluginsModule from '@tarakamail/core/plugins'
import configModule2 from './config'
import queueModule from './queue'
import { createOutboundQueue } from './queue'
import hmailModule from './hmail'
import todoModule from './todo'
import qfileModule from './qfile'


const fs = promisesModule
const path = pathModule

const { Address } = emailAddressmodule
const config = configModule
const constants = constantsModule
const netUtils = netUtilsmodule
const utils = utilsModule
const ResultStore = resultsModule

const logger = loggerModule
const trans = transactionModule
const plugins = pluginsModule
const FsyncWriteStream = utils.FsyncWriteStream

const obc = configModule2
const queuelib = queueModule
const HMailItem = hmailModule
HMailItem.setOutbound(api)
const TODOItem = todoModule
const _qfile = (api.qfile = qfileModule)

const { queueDir, tempFailQueue, deliveryQueue } = queuelib

const smtpIni = config.get('smtp.ini', {
    booleans: ['+headers.add_received'],
})

api.tempFailQueue = tempFailQueue
api.deliveryQueue = deliveryQueue

api.name = 'outbound'
api.netUtils = netUtils
api.config = config

const qlfns = [
    'getStats',
    'listQueue',
    'statQueue',
    'scanQueuePids',
    'flushQueue',
    'loadPidQueue',
    'ensureQueueDir',
    'initQueue',
    'stats',
]
for (const n of qlfns) {
    api[n] = queuelib[n]
}

async function handleProcessMessage(runtime, msg) {
    if (!msg.event) return

    try {
        if (msg.event === 'outbound.load_pid_queue') {
            await runtime.loadPidQueue(msg.data)
            return
        }
        if (msg.event === 'outbound.flush_queue') {
            await runtime.flushQueue(msg.domain, runtime.platform.pid)
            return
        }
        if (msg.event === 'outbound.shutdown') {
            logger.info(api, 'Shutting down temp fail queue')
            runtime.tempFailQueue.shutdown()
            return
        }
        // ignores the message
    } catch (err) {
        logger.error(api, err)
        return
    }
}

api.sendEmail = function (from, to, contents, next, options = {}) {
    const dotStuffed = options.dotStuffed ?? false
    const notes = options.notes ?? null
    const origin = options.origin ?? api

    logger.info('Sending email via params', origin)

    const transaction = trans.createTransaction(null, smtpIni)

    logger.info(`Created transaction: ${transaction.uuid}`, origin)

    // Adding notes passed as parameter
    if (notes) transaction.notes = notes

    // set MAIL FROM address, and parse if it's not an Address object
    if (from instanceof Address) {
        transaction.mailFrom = from
    } else {
        try {
            from = new Address(from)
        } catch (err) {
            return next(constants.deny, `Malformed from: ${err}`)
        }
        transaction.mailFrom = from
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

    transaction.rcptTo = to

    // Set data_lines to lines in contents
    if (typeof contents == 'string') {
        let match
        while ((match = utils.lineRegexp.exec(contents))) {
            let line = match[1]
            line = line.replace(/\r?\n?$/, '\r\n') // make sure it ends in \r\n
            if (dotStuffed === false && line.length >= 3 && line.substring(0, 1) === '.') {
                line = `.${line}`
            }
            transaction.addData(Buffer.from(line))
            contents = contents.substring(match[1].length)
            if (contents.length === 0) {
                break
            }
        }
    } else {
        // Assume a stream
        return streamLineReader(contents, transaction, (err) => {
            if (err) {
                return next(constants.denysoft, `Error from stream line reader: ${err}`)
            }
            api.sendTransEmail(transaction, next)
        })
    }

    transaction.messageStream.addLineEnd()

    // Allow for the removal of Message-Id and/or Date headers which
    // is useful when resending mail from a quarantine.
    if (options.removeMsgid) {
        transaction.removeHeader('Message-Id')
    }
    if (options.removeDate) {
        transaction.removeHeader('Date')
    }

    this.sendTransEmail(transaction, next)
}

function streamLineReader(stream, transaction, cb) {
    let currentData = ''
    function processData(data) {
        currentData += data.toString()
        let results
        while ((results = utils.lineRegexp.exec(currentData))) {
            const thisLine = results[1]
            currentData = currentData.slice(thisLine.length)
            if (!(currentData.length || thisLine.length)) {
                return
            }
            transaction.addData(Buffer.from(thisLine))
        }
    }

    function processEnd() {
        if (currentData.length) {
            transaction.addData(Buffer.from(currentData))
        }
        currentData = ''
        transaction.messageStream.addLineEnd()
        cb()
    }

    stream.on('data', processData)
    stream.once('end', processEnd)
    stream.once('error', cb)
}

function getDeliveries(transaction) {
    const deliveries = []

    if (obc.cfg.alwaysSplit) {
        logger.debug(api, 'always split')
        for (const rcpt of transaction.rcptTo) {
            deliveries.push({ domain: rcpt.host, rcpts: [rcpt] })
        }
        return deliveries
    }

    // First get each domain
    const recips = {}
    for (const rcpt of transaction.rcptTo) {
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

api.sendTransEmail = function (transaction, next) {
    // add potentially missing headers
    if (!transaction.header.getAll('Message-Id').length) {
        logger.info(api, 'Adding missing Message-Id header')
        transaction.addHeader('Message-Id', `<${transaction.uuid}@${netUtils.getPrimaryHostName()}>`)
    }
    if (transaction.header.get('Message-Id') === '<>') {
        logger.info(api, 'Replacing empty Message-Id header')
        transaction.removeHeader('Message-Id')
        transaction.addHeader('Message-Id', `<${transaction.uuid}@${netUtils.getPrimaryHostName()}>`)
    }
    if (!transaction.header.getAll('Date').length) {
        logger.info(api, 'Adding missing Date header')
        transaction.addHeader('Date', utils.dateToStr(new Date()))
    }

    if (obc.cfg.receivedHeader !== 'disabled') {
        transaction.addLeadingHeader('Received', `(${obc.cfg.receivedHeader}); ${utils.dateToStr(new Date())}`)
    }

    const connection = { transaction }

    logger.addLogMethods(connection)
    if (!transaction.results) {
        logger.debug(api, 'adding results store')
        transaction.results = new ResultStore(connection)
    }

    connection.preSendTransEmailRespond = async () => {
        const deliveries = getDeliveries(transaction)
        const hmails = []
        const okPaths = []

        let todoIndex = 1

        // See haraka/Haraka#3551
        await new Promise((resolve) => setImmediate(resolve))

        try {
            for (const deliv of deliveries) {
                const todo = new TODOItem(deliv.domain, deliv.rcpts, transaction)
                todo.uuid = `${todo.uuid}.${todoIndex}`
                todoIndex++
                await this.processDelivery(okPaths, todo, hmails)
            }
        } catch (err) {
            for (let i = 0, l = okPaths.length; i < l; i++) {
                await fs.unlink(okPaths[i]).catch(() => {})
            }
            transaction.results.add({ name: 'outbound' }, { err })
            if (next) next(constants.denysoft, err)
            return
        }

        for (const hmail of hmails) {
            this.deliveryQueue.push(hmail)
        }

        transaction.results.add({ name: 'outbound' }, { pass: 'queued' })
        if (next) next(constants.ok, `Message Queued (${transaction.uuid})`)
    }

    plugins.runHooks('pre_send_trans_email', connection)
}

api.processDelivery = function (okPaths, todo, hmails) {
    return new Promise((resolve, reject) => {
        logger.info(api, `Transaction delivery for domain: ${todo.domain}`)
        const fname = _qfile.name()
        const tmpPath = path.join(this.queueDir, `${_qfile.platformDOT}${fname}`)
        const ws = new FsyncWriteStream(tmpPath, {
            flags: constants.writeExcl,
        })

        ws.on('close', async () => {
            const destPath = path.join(this.queueDir, fname)
            try {
                await fs.rename(tmpPath, destPath)
                hmails.push(new HMailItem(fname, destPath, todo.notes, this.queue, this))
                okPaths.push(destPath)
                resolve()
            } catch (err) {
                logger.error(api, `Unable to rename tmp file: ${err}`)
                await fs.unlink(tmpPath).catch(() => {})
                reject('Queue error')
            }
        })

        ws.on('error', async (err) => {
            logger.error(api, `Unable to write queue file (${fname}): ${err}`)
            ws.destroy()
            await fs.unlink(tmpPath).catch(() => {})
            reject('Queueing failed')
        })

        this.buildTodo(todo, ws, () => {
            todo.messageStream.pipe(ws, {
                dotStuffed: false,
            })
        })
    })
}

api.buildTodo = (todo, ws, writeMore) => {
    const todoStr = `\n${JSON.stringify(todo, excludeFromJson, '\t')}\n`
    const todoLen = Buffer.byteLength(todoStr)

    const buf = Buffer.alloc(4 + todoLen)
    buf.writeUInt32BE(todoLen, 0)
    buf.write(todoStr, 4)

    const continueWriting = ws.write(buf)
    if (continueWriting) {
        process.nextTick(writeMore)
        return
    }

    ws.once('drain', writeMore)
}

// Replacer function to exclude items from the queue file header
function excludeFromJson(key, value) {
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
        queueDir: queue.queueDir,
        tempFailQueue: queue.tempFailQueue,
        platform,
        deliveryQueue: queue.deliveryQueue,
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
        runtime.tempFailQueue.shutdown()
        runtime._started = false
    }
    return runtime
}

export default api
const exportedTempFailQueue = api.tempFailQueue
export { exportedTempFailQueue as tempFailQueue }
const exportedDeliveryQueue = api.deliveryQueue
export { exportedDeliveryQueue as deliveryQueue }
const exportedName = api.name
export { exportedName as name }
const exportedNetUtils = api.netUtils
export { exportedNetUtils as netUtils }
const exportedConfig = api.config
export { exportedConfig as config }
const exportedQfile = api.qfile
export { exportedQfile as qfile }
const exportedSendEmail = api.sendEmail
export { exportedSendEmail as sendEmail }
const exportedSendTransEmail = api.sendTransEmail
export { exportedSendTransEmail as sendTransEmail }
const exportedProcessDelivery = api.processDelivery
export { exportedProcessDelivery as processDelivery }
const exportedBuildTodo = api.buildTodo
export { exportedBuildTodo as buildTodo }
const exportedTodoitem = api.TODOItem
export { exportedTodoitem as TODOItem }
const exportedHmailitem = api.HMailItem
export { exportedHmailitem as HMailItem }
