import fs from 'node:fs'
import path from 'node:path'

// quarantine


export function register () {
    this.loadQuarantineIni()

    this.registerHook('queue', 'quarantine')
    this.registerHook('queue_outbound', 'quarantine')
}

export function hookInitMaster (next) {
    this.initQuarantineDir(() => {
        this.cleanTmpDirectory(next)
    })
}

export function loadQuarantineIni () {
    this.cfg = this.config.get('quarantine.ini', () => {
        this.loadQuarantineIni()
    })
}

export const zeroPad = (n, digits) => {
    n = n.toString()
    while (n.length < digits) {
        n = `0${n}`
    }
    return n
}

export function cleanTmpDirectory (next) {
    const tmpDir = path.join(this.getBaseDir(), 'tmp')

    if (fs.existsSync(tmpDir)) {
        const dirent = fs.readdirSync(tmpDir)
        this.loginfo(`Removing temporary files from: ${tmpDir}`)
        for (const element of dirent) {
            fs.unlinkSync(path.join(tmpDir, element))
        }
    }
    next()
}

function wantsQuarantine(connection) {
    const { notes, transaction } = connection ?? {}

    if (notes.quarantine) return notes.quarantine

    if (transaction.notes.quarantine) return transaction.notes.quarantine

    return transaction.notes.get('queue.wants') === 'quarantine'
}

export function getBaseDir () {
    if (this.cfg.main.quarantinePath) return this.cfg.main.quarantinePath
    return '/var/spool/haraka/quarantine'
}

export function initQuarantineDir (done) {
    const tmpDir = path.join(this.getBaseDir(), 'tmp')
    fs.promises
        .mkdir(tmpDir, { recursive: true })
        .then(() => this.loginfo(`created ${tmpDir}`))
        .catch(() => this.logerror(`Unable to create ${tmpDir}`))
        .finally(done)
}

export function quarantine (next, connection) {
    const quarantine = wantsQuarantine(connection)
    this.logdebug(`quarantine: ${quarantine}`)
    if (!quarantine) return next()

    // Calculate date in YYYYMMDD format
    const d = new Date()
    const yyyymmdd = d.getFullYear() + zeroPad(d.getMonth() + 1, 2) + this.zeroPad(d.getDate(), 2)

    let subdir = yyyymmdd
    // Allow either boolean or a sub-directory to be specified

    if (typeof quarantine !== 'boolean' && quarantine !== 1) {
        subdir = path.join(quarantine, yyyymmdd)
    }

    const txn = connection?.transaction
    if (!txn) return next()

    const baseDir = this.getBaseDir()
    const msgDir = path.join(baseDir, subdir)
    const tmpPath = path.join(baseDir, 'tmp', txn.uuid)
    const msgPath = path.join(msgDir, txn.uuid)

    // Create all the directories recursively if they do not exist.
    // Then write the file to a temporary directory first, once this is
    // successful we hardlink the file to the final destination and then
    // remove the temporary file to guarantee a complete file in the
    // final destination.
    fs.promises
        .mkdir(msgDir, { recursive: true })
        .catch(() => {
            connection.logerror(this, `Error creating directory: ${msgDir}`)
            next()
        })
        .then(() => {
            const ws = fs.createWriteStream(tmpPath)

            ws.on('error', (err) => {
                connection.logerror(this, `Error writing quarantine file: ${err.message}`)
                return next()
            })
            ws.on('close', () => {
                fs.link(tmpPath, msgPath, (err) => {
                    if (err) {
                        connection.logerror(this, `Error writing quarantine file: ${err}`)
                    } else {
                        // Add a note to where we stored the message
                        txn.notes.quarantined = msgPath
                        txn.results.add(this, { pass: msgPath, emit: true })
                        // Now delete the temporary file
                        fs.unlink(tmpPath, () => {})
                    }
                    // Using notes.quarantine_action to decide what to do after the message is quarantined.
                    // Format can be either action = [ code, msg ] or action = code
                    const action = connection.notes.quarantineAction || txn.notes.quarantineAction
                    if (!action) return next()
                    if (Array.isArray(action)) return next(action[0], action[1])
                    return next(action)
                })
            })
            txn.messageStream.pipe(ws, { lineEndings: '\n' })
        })
}

const plugin = { cleanTmpDirectory, getBaseDir, hookInitMaster, initQuarantineDir, loadQuarantineIni, quarantine, register, zeroPad }
export default plugin
