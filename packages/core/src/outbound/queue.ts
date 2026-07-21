import child_processModule from 'node:child_process'
import promisesModule from 'node:fs/promises'
import pathModule from 'node:path'
import email_addressModule from '@tarakamail/email-address'
import configModule from '@tarakamail/config'
import utilsModule from '@tarakamail/utils'
import loggerModule from '../logger'
import hmailModule from './hmail'
import configModule2 from './config'
import qfileModule from './qfile'
import tlsModule from './tls'
import { fileURLToPath } from 'node:url'


const child_process = child_processModule
const fs = promisesModule
const path = pathModule

const { Address } = email_addressModule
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
        while (this.running < obc.cfg.concurrency_max && this.tasks.length > 0) {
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
api.queue_dir = queueDir

const load_queue = new Queue(async (file) => {
    const hmail = new HMailItem(file, path.join(api.queue_dir, file), undefined, api, api.outbound)
    api._add_hmail(hmail)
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

let in_progress = 0
const delivery_queue = (api.delivery_queue = new Queue(async (hmail) => {
    in_progress++
    await new Promise((resolve) => {
        hmail.next_cb = () => {
            in_progress--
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

const temp_fail_queue = (api.temp_fail_queue = new TimerQueue(1000, { logger }))

let queue_count = 0

api.get_stats = () => `${in_progress}/${api.delivery_queue.length()}/${api.temp_fail_queue.length()}`

api.list_queue = async () => {
    return api._load_cur_queue(null, api._list_file)
}

api._stat_file = async () => {
    queue_count++
}

api.stat_queue = async () => {
    await api._load_cur_queue(null, api._stat_file)
    return api.stats()
}

api.init_queue = async (pid) => {
    // Initialise and load queue
    // This function is called first when not running under cluster,
    await api.ensure_queue_dir()
    await api.delete_dot_files()

    await api._load_cur_queue(pid, api._add_file)
    logger.info(api, `[pid: ${pid}] ${delivery_queue.length()} files in my delivery queue`)
    logger.info(api, `[pid: ${pid}] ${load_queue.length()} files in my load queue`)
    logger.info(api, `[pid: ${pid}] ${temp_fail_queue.length()} files in my temp fail queue`)
}

api._load_cur_queue = async (pid, iteratee) => {
    logger.info(api, 'Loading outbound queue from ', api.queue_dir)
    let files
    try {
        files = await fs.readdir(api.queue_dir)
    } catch (err) {
        logger.error(api, `Failed to load queue directory (${api.queue_dir}): ${err}`)
        throw err
    }

    api.cur_time = new Date() // set once so we're not calling it a lot

    return await api.load_queue_files(pid, files, iteratee)
}

api.read_parts = (file) => {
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

api.rename_to_actual_pid = async (file, parts) => {
    // maintain some original details for the rename
    const new_filename = _qfile.name({
        arrival: parts.arrival,
        uid: parts.uid,
        next_attempt: parts.next_attempt,
        attempts: parts.attempts,
    })

    try {
        await fs.rename(path.join(api.queue_dir, file), path.join(api.queue_dir, new_filename))
        return new_filename
    } catch (err) {
        throw new Error(`Unable to rename queue file: ${file} to ${new_filename}`, {
            cause: err,
        })
    }
}

api._add_file = async (file) => {
    const parts = _qfile.parts(file)

    if (parts.next_attempt <= api.cur_time) {
        logger.debug(api, `File ${file} needs processing now`)
        load_queue.push(file)
    } else {
        logger.debug(api, `File ${file} needs processing later: ${parts.next_attempt - api.cur_time}ms`)
        temp_fail_queue.add(file, parts.next_attempt - api.cur_time, () => {
            load_queue.push(file)
        })
    }
    return file
}

api.load_queue_files = async (pid, input_files, iteratee) => {
    const searchPid = parseInt(pid)

    let stat_renamed = 0
    let stat_loaded = 0

    if (searchPid) {
        logger.info(api, `Grabbing queue files for pid: ${pid}`)
    } else {
        logger.info(api, 'Loading the queue...')
    }

    const results = await Promise.all(
        input_files.map(async (file) => {
            const parts = api.read_parts(file)
            if (!parts) return null

            if (!searchPid) {
                stat_loaded++
                return file
            }

            if (parts.pid !== searchPid) return null

            try {
                const renamed_file = await api.rename_to_actual_pid(file, parts)
                stat_renamed++
                stat_loaded++
                return renamed_file
            } catch (error) {
                logger.error(api, `${error.message}`)
                return null
            }
        }),
    )

    if (searchPid) logger.info(api, `[pid: ${pid}] ${stat_renamed} files old PID queue fixed up`)
    logger.debug(api, `[pid: ${pid}] ${stat_loaded} files loaded`)

    const iterateeResults = await Promise.all(results.filter((i) => i).map(async (item) => await iteratee(item)))

    return iterateeResults.filter((result) => result !== null && result !== undefined)
}

api.stats = () => {
    return {
        queue_dir: api.queue_dir,
        queue_count,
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

api._list_file = async (file) => {
    let handle
    try {
        const filePath = path.join(api.queue_dir, file)

        handle = await fs.open(filePath, 'r')

        // Read first 4 bytes to get the todo length
        const buf = Buffer.alloc(4)
        await readFull(handle, buf, 0, 4, 0)
        const todo_len = (buf[0] << 24) + (buf[1] << 16) + (buf[2] << 8) + buf[3]

        const todoBuf = Buffer.alloc(todo_len)
        await readFull(handle, todoBuf, 0, todo_len, 4)

        const todo = todoBuf.toString('utf8')
        const todo_struct = JSON.parse(todo)
        todo_struct.rcpt_to = todo_struct.rcpt_to.map((a) => new Address(a))
        todo_struct.mail_from = new Address(todo_struct.mail_from)
        todo_struct.file = file
        todo_struct.full_path = filePath
        const parts = _qfile.parts(file)
        todo_struct.pid = parts?.pid || null
        return todo_struct
    } catch (err) {
        console.error(`Error reading queue file: ${file}:`, err)
        return null
    } finally {
        if (handle)
            await handle.close().catch((err) => console.error(`Failed to close queue file handle for ${file}:`, err))
    }
}

api.flush_queue = async (domain, pid) => {
    if (domain) {
        try {
            const qlist = await api.list_queue()
            for (const todo of qlist) {
                if (todo.domain.toLowerCase() !== domain.toLowerCase()) continue
                if (pid && todo.pid !== pid) continue
                delivery_queue.push(new HMailItem(todo.file, todo.full_path, undefined, api))
            }
        } catch (err) {
            logger.error(api, `Failed to load queue: ${err.message}`)
        }
    } else {
        temp_fail_queue.drain()
    }
}

api.load_pid_queue = async (pid) => {
    logger.info(api, `Loading queue for pid: ${pid}`)
    await api.init_queue(pid)
}

api.ensure_queue_dir = async () => {
    // this code is only run at start-up.
    try {
        await fs.access(api.queue_dir)
        return // directory already exists
    } catch (ignore) {
        // directory doesn't exist, try to create it
    }

    logger.debug(api, `Creating queue directory ${api.queue_dir}`)
    try {
        await fs.mkdir(api.queue_dir, { mode: 493 }) // 493 == 0755
        const cfg = config.get('smtp.ini')
        let uid
        let gid
        if (cfg.user) uid = parseInt(child_process.execSync(`id -u ${cfg.user}`).toString().trim(), 10)
        if (cfg.group) gid = parseInt(child_process.execSync(`id -g ${cfg.group}`).toString().trim(), 10)
        if (uid && gid) {
            await fs.chown(api.queue_dir, uid, gid)
        } else if (uid) {
            await fs.chown(api.queue_dir, uid, -1)
        }
    } catch (err) {
        if (err.code !== 'EEXIST') {
            logger.error(api, `Error creating queue directory: ${err}`)
            throw err
        }
    }
}

api.delete_dot_files = async () => {
    try {
        const files = await fs.readdir(api.queue_dir)
        for (const file of files) {
            if (file.startsWith(_qfile.platformDOT)) {
                logger.warn(api, `Removing left over dot-file: ${file}`)
                await fs.unlink(path.join(api.queue_dir, file))
            }
        }
    } catch (err) {
        logger.error(api, `Error deleting dot files: ${err}`)
    }
}

api._add_hmail = (hmail) => {
    if (hmail.next_process <= api.cur_time) {
        delivery_queue.push(hmail)
    } else {
        temp_fail_queue.add(hmail.filename, hmail.next_process - api.cur_time, () => {
            delivery_queue.push(hmail)
        })
    }
}

api.scan_queue_pids = async () => {
    // Under cluster, this is called first by the master
    await api.ensure_queue_dir()
    await api.delete_dot_files()

    let files
    try {
        files = await fs.readdir(api.queue_dir)
    } catch (err) {
        logger.error(api, `Failed to load queue directory (${api.queue_dir}): ${err}`)
        throw err
    }

    const pids = {}

    for (const file of files) {
        const parts = api.read_parts(file)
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
HMailItem.set_queue(api)

export default api
const exported_name = api.name
export { exported_name as name }
const exported_queue_dir = api.queue_dir
export { exported_queue_dir as queue_dir }
const exported_delivery_queue = api.delivery_queue
export { exported_delivery_queue as delivery_queue }
const exported_temp_fail_queue = api.temp_fail_queue
export { exported_temp_fail_queue as temp_fail_queue }
const exported_get_stats = api.get_stats
export { exported_get_stats as get_stats }
const exported_list_queue = api.list_queue
export { exported_list_queue as list_queue }
const exported__stat_file = api._stat_file
export { exported__stat_file as _stat_file }
const exported_stat_queue = api.stat_queue
export { exported_stat_queue as stat_queue }
const exported_init_queue = api.init_queue
export { exported_init_queue as init_queue }
const exported__load_cur_queue = api._load_cur_queue
export { exported__load_cur_queue as _load_cur_queue }
const exported_read_parts = api.read_parts
export { exported_read_parts as read_parts }
const exported_rename_to_actual_pid = api.rename_to_actual_pid
export { exported_rename_to_actual_pid as rename_to_actual_pid }
const exported__add_file = api._add_file
export { exported__add_file as _add_file }
const exported_load_queue_files = api.load_queue_files
export { exported_load_queue_files as load_queue_files }
const exported_stats = api.stats
export { exported_stats as stats }
const exported__list_file = api._list_file
export { exported__list_file as _list_file }
const exported_flush_queue = api.flush_queue
export { exported_flush_queue as flush_queue }
const exported_load_pid_queue = api.load_pid_queue
export { exported_load_pid_queue as load_pid_queue }
const exported_ensure_queue_dir = api.ensure_queue_dir
export { exported_ensure_queue_dir as ensure_queue_dir }
const exported_delete_dot_files = api.delete_dot_files
export { exported_delete_dot_files as delete_dot_files }
const exported__add_hmail = api._add_hmail
export { exported__add_hmail as _add_hmail }
const exported_scan_queue_pids = api.scan_queue_pids
export { exported_scan_queue_pids as scan_queue_pids }
const exported_cur_time = api.cur_time
export { exported_cur_time as cur_time }
