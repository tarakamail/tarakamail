import childProcessmodule from 'node:child_process'
import promisesModule from 'node:fs/promises'
import pathModule from 'node:path'
import emailAddressmodule from '@tarakamail/core/address'
import configModule from '@tarakamail/config'
import utilsModule from '@tarakamail/core/utils'
import loggerModule from '@tarakamail/core/logger'
import hmailModule from './hmail'
import configModule2 from './config'
import qfileModule from './qfile'
import tlsModule from './tls'
import { fileURLToPath } from 'node:url'


const childProcess = childProcessmodule
const fs = promisesModule
const path = pathModule

const { Address } = emailAddressmodule
const config = configModule
const utils = utilsModule

const logger = loggerModule
const TimerQueue = utils.TimerQueue
const HMailItem = hmailModule
const obc = configModule2
const _qfile = qfileModule
const obtls = tlsModule

export function createOutboundQueue(options) {
const api = {}
const queueDir = options?.queueDir
if (!queueDir || !path.isAbsolute(queueDir)) {
    throw new TypeError('createOutboundQueue requires an absolute queueDir')
}

class Queue {
    constructor(worker) {
        this.worker = worker
        this.tasks = []
        this.running = 0
        this._scheduled = false
    }

    push(task) {
        this.tasks.push(task)
        this._schedule()
    }

    length() {
        return this.tasks.length + this.running
    }

    _schedule() {
        if (this._scheduled) return
        this._scheduled = true
        setImmediate(() => {
            this._scheduled = false
            this._process()
        })
    }

    _process() {
        while (this.running < obc.cfg.concurrencyMax && this.tasks.length > 0) {
            this.running++

            this.worker(this.tasks.shift())
                .catch((err) => {
                    logger.error(api, `Queue worker error: ${err}`)
                })
                .finally(() => {
                    this.running--
                    this._schedule()
                })
        }
    }
}

api.name = 'outbound/queue'
api.queueDir = queueDir

const loadQueue = new Queue(async (file) => {
    const hmail = new HMailItem(file, path.join(api.queueDir, file), undefined, api, api.outbound)
    api._addHmail(hmail)
    await new Promise((resolve, reject) => {
        const onReady = () => {
            hmail.off('error', onError)
            resolve()
        }
        const onError = (err) => {
            hmail.off('ready', onReady)
            reject(err)
        }
        hmail.once('ready', onReady)
        hmail.once('error', onError)
    })
})

let inProgress = 0
const deliveryQueue = (api.deliveryQueue = new Queue(async (hmail) => {
    inProgress++
    await new Promise((resolve) => {
        hmail.nextCb = () => {
            inProgress--
            resolve()
        }
        if (obtls.cfg) {
            hmail.send()
        } else {
            obtls.init(() => {
                hmail.send()
            })
        }
    })
}))

const tempFailQueue = (api.tempFailQueue = new TimerQueue(1000, { logger }))

let queueCount = 0

api.getStats = () => `${inProgress}/${api.deliveryQueue.length()}/${api.tempFailQueue.length()}`

api.listQueue = async () => {
    return api._loadCurQueue(null, api._listFile)
}

api._statFile = async () => {
    queueCount++
}

api.statQueue = async () => {
    await api._loadCurQueue(null, api._statFile)
    return api.stats()
}

api.initQueue = async (pid) => {
    // Initialise and load queue
    // This function is called first when not running under cluster,
    await api.ensureQueueDir()
    await api.deleteDotFiles()

    await api._loadCurQueue(pid, api._addFile)
    logger.info(api, `[pid: ${pid}] ${deliveryQueue.length()} files in my delivery queue`)
    logger.info(api, `[pid: ${pid}] ${loadQueue.length()} files in my load queue`)
    logger.info(api, `[pid: ${pid}] ${tempFailQueue.length()} files in my temp fail queue`)
}

api._loadCurQueue = async (pid, iteratee) => {
    logger.info(api, 'Loading outbound queue from ', api.queueDir)
    let files
    try {
        files = await fs.readdir(api.queueDir)
    } catch (err) {
        logger.error(api, `Failed to load queue directory (${api.queueDir}): ${err}`)
        throw err
    }

    api.curTime = new Date() // set once so we're not calling it a lot

    return await api.loadQueueFiles(pid, files, iteratee)
}

api.readParts = (file) => {
    if (file.startsWith(_qfile.platformDOT)) {
        logger.warn(api, `'Skipping' dot-file in queue folder: ${file}`)
        return false
    }

    if (file.startsWith('error.')) {
        logger.warn(api, `'Skipping' error file in queue folder: ${file}`)
        return false
    }

    const parts = _qfile.parts(file)
    if (!parts) {
        logger.error(api, `Unrecognized file in queue folder: ${file}`)
        return false
    }

    return parts
}

api.renameToActualPid = async (file, parts) => {
    // maintain some original details for the rename
    const newFilename = _qfile.name({
        arrival: parts.arrival,
        uid: parts.uid,
        nextAttempt: parts.nextAttempt,
        attempts: parts.attempts,
    })

    try {
        await fs.rename(path.join(api.queueDir, file), path.join(api.queueDir, newFilename))
        return newFilename
    } catch (err) {
        throw new Error(`Unable to rename queue file: ${file} to ${newFilename}`, {
            cause: err,
        })
    }
}

api._addFile = async (file) => {
    const parts = _qfile.parts(file)

    if (parts.nextAttempt <= api.curTime) {
        logger.debug(api, `File ${file} needs processing now`)
        loadQueue.push(file)
    } else {
        logger.debug(api, `File ${file} needs processing later: ${parts.nextAttempt - api.curTime}ms`)
        tempFailQueue.add(file, parts.nextAttempt - api.curTime, () => {
            loadQueue.push(file)
        })
    }
    return file
}

api.loadQueueFiles = async (pid, inputFiles, iteratee) => {
    const searchPid = parseInt(pid)

    let statRenamed = 0
    let statLoaded = 0

    if (searchPid) {
        logger.info(api, `Grabbing queue files for pid: ${pid}`)
    } else {
        logger.info(api, 'Loading the queue...')
    }

    const results = await Promise.all(
        inputFiles.map(async (file) => {
            const parts = api.readParts(file)
            if (!parts) return null

            if (!searchPid) {
                statLoaded++
                return file
            }

            if (parts.pid !== searchPid) return null

            try {
                const renamedFile = await api.renameToActualPid(file, parts)
                statRenamed++
                statLoaded++
                return renamedFile
            } catch (error) {
                logger.error(api, `${error.message}`)
                return null
            }
        }),
    )

    if (searchPid) logger.info(api, `[pid: ${pid}] ${statRenamed} files old PID queue fixed up`)
    logger.debug(api, `[pid: ${pid}] ${statLoaded} files loaded`)

    const iterateeResults = await Promise.all(results.filter((i) => i).map(async (item) => await iteratee(item)))

    return iterateeResults.filter((result) => result !== null && result !== undefined)
}

api.stats = () => {
    return {
        queueDir: api.queueDir,
        queueCount,
    }
}

// position `position`. Loops to handle partial reads.
// Read exactly `length` bytes into `buffer` starting at `offset`, from file
async function readFull(handle, buffer, offset, length, position) {
    let totalRead = 0
    while (totalRead < length) {
        const { bytesRead } = await handle.read(buffer, offset + totalRead, length - totalRead, position + totalRead)
        if (bytesRead === 0) {
            throw new Error(`Unexpected end of file: read ${totalRead} of ${length} bytes`)
        }
        totalRead += bytesRead
    }
}

api._listFile = async (file) => {
    let handle
    try {
        const filePath = path.join(api.queueDir, file)

        handle = await fs.open(filePath, 'r')

        // Read first 4 bytes to get the todo length
        const buf = Buffer.alloc(4)
        await readFull(handle, buf, 0, 4, 0)
        const todoLen = (buf[0] << 24) + (buf[1] << 16) + (buf[2] << 8) + buf[3]

        const todoBuf = Buffer.alloc(todoLen)
        await readFull(handle, todoBuf, 0, todoLen, 4)

        const todo = todoBuf.toString('utf8')
        const todoStruct = JSON.parse(todo)
        todoStruct.rcptTo ??= todoStruct['rcpt_to']
        todoStruct.mailFrom ??= todoStruct['mail_from']
        todoStruct.rcptTo = todoStruct.rcptTo.map((a) => new Address(a))
        todoStruct.mailFrom = new Address(todoStruct.mailFrom)
        todoStruct.file = file
        todoStruct.fullPath = filePath
        const parts = _qfile.parts(file)
        todoStruct.pid = parts?.pid || null
        return todoStruct
    } catch (err) {
        console.error(`Error reading queue file: ${file}:`, err)
        return null
    } finally {
        if (handle)
            await handle.close().catch((err) => console.error(`Failed to close queue file handle for ${file}:`, err))
    }
}

api.flushQueue = async (domain, pid) => {
    if (domain) {
        try {
            const qlist = await api.listQueue()
            for (const todo of qlist) {
                if (todo.domain.toLowerCase() !== domain.toLowerCase()) continue
                if (pid && todo.pid !== pid) continue
                deliveryQueue.push(new HMailItem(todo.file, todo.fullPath, undefined, api))
            }
        } catch (err) {
            logger.error(api, `Failed to load queue: ${err.message}`)
        }
    } else {
        tempFailQueue.drain()
    }
}

api.loadPidQueue = async (pid) => {
    logger.info(api, `Loading queue for pid: ${pid}`)
    await api.initQueue(pid)
}

api.ensureQueueDir = async () => {
    // this code is only run at start-up.
    try {
        await fs.access(api.queueDir)
        return // directory already exists
    } catch (ignore) {
        // directory doesn't exist, try to create it
    }

    logger.debug(api, `Creating queue directory ${api.queueDir}`)
    try {
        await fs.mkdir(api.queueDir, { mode: 493 }) // 493 == 0755
        const cfg = config.get('smtp.ini')
        let uid
        let gid
        if (cfg.user) uid = parseInt(childProcess.execSync(`id -u ${cfg.user}`).toString().trim(), 10)
        if (cfg.group) gid = parseInt(childProcess.execSync(`id -g ${cfg.group}`).toString().trim(), 10)
        if (uid && gid) {
            await fs.chown(api.queueDir, uid, gid)
        } else if (uid) {
            await fs.chown(api.queueDir, uid, -1)
        }
    } catch (err) {
        if (err.code !== 'EEXIST') {
            logger.error(api, `Error creating queue directory: ${err}`)
            throw err
        }
    }
}

api.deleteDotFiles = async () => {
    try {
        const files = await fs.readdir(api.queueDir)
        for (const file of files) {
            if (file.startsWith(_qfile.platformDOT)) {
                logger.warn(api, `Removing left over dot-file: ${file}`)
                await fs.unlink(path.join(api.queueDir, file))
            }
        }
    } catch (err) {
        logger.error(api, `Error deleting dot files: ${err}`)
    }
}

api._addHmail = (hmail) => {
    if (hmail.nextProcess <= api.curTime) {
        deliveryQueue.push(hmail)
    } else {
        tempFailQueue.add(hmail.filename, hmail.nextProcess - api.curTime, () => {
            deliveryQueue.push(hmail)
        })
    }
}

api.scanQueuePids = async () => {
    // Under cluster, this is called first by the master
    await api.ensureQueueDir()
    await api.deleteDotFiles()

    let files
    try {
        files = await fs.readdir(api.queueDir)
    } catch (err) {
        logger.error(api, `Failed to load queue directory (${api.queueDir}): ${err}`)
        throw err
    }

    const pids = {}

    for (const file of files) {
        const parts = api.readParts(file)
        if (parts) pids[parts.pid] = true
    }

    return Object.keys(pids)
}

return api
}

const configuredQueueDir = config.get('queue_dir')
const compatibilityQueueDir = configuredQueueDir
    ? path.resolve(configuredQueueDir)
    : path.resolve(fileURLToPath(new URL('../../queue', import.meta.url)))
const api = createOutboundQueue({ queueDir: compatibilityQueueDir })
HMailItem.setQueue(api)

export default api
const exportedName = api.name
export { exportedName as name }
const exportedQueueDir = api.queueDir
export { exportedQueueDir as queueDir }
const exportedDeliveryQueue = api.deliveryQueue
export { exportedDeliveryQueue as deliveryQueue }
const exportedTempFailQueue = api.tempFailQueue
export { exportedTempFailQueue as tempFailQueue }
const exportedGetStats = api.getStats
export { exportedGetStats as getStats }
const exportedListQueue = api.listQueue
export { exportedListQueue as listQueue }
const exportedStatFile = api._statFile
export { exportedStatFile as _statFile }
const exportedStatQueue = api.statQueue
export { exportedStatQueue as statQueue }
const exportedInitQueue = api.initQueue
export { exportedInitQueue as initQueue }
const exportedLoadCurQueue = api._loadCurQueue
export { exportedLoadCurQueue as _loadCurQueue }
const exportedReadParts = api.readParts
export { exportedReadParts as readParts }
const exportedRenameToActualPid = api.renameToActualPid
export { exportedRenameToActualPid as renameToActualPid }
const exportedAddFile = api._addFile
export { exportedAddFile as _addFile }
const exportedLoadQueueFiles = api.loadQueueFiles
export { exportedLoadQueueFiles as loadQueueFiles }
const exportedStats = api.stats
export { exportedStats as stats }
const exportedListFile = api._listFile
export { exportedListFile as _listFile }
const exportedFlushQueue = api.flushQueue
export { exportedFlushQueue as flushQueue }
const exportedLoadPidQueue = api.loadPidQueue
export { exportedLoadPidQueue as loadPidQueue }
const exportedEnsureQueueDir = api.ensureQueueDir
export { exportedEnsureQueueDir as ensureQueueDir }
const exportedDeleteDotFiles = api.deleteDotFiles
export { exportedDeleteDotFiles as deleteDotFiles }
const exportedAddHmail = api._addHmail
export { exportedAddHmail as _addHmail }
const exportedScanQueuePids = api.scanQueuePids
export { exportedScanQueuePids as scanQueuePids }
const exportedCurTime = api.curTime
export { exportedCurTime as curTime }
