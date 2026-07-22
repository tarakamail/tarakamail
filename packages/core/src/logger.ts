import utilModule from 'node:util'
import ttyModule from 'node:tty'
import configModule from '@tarakamail/config'
import constantsModule from '@tarakamail/core/constants'

// Log class

const util = utilModule
const tty = ttyModule

const config = configModule
const constants = constantsModule

let plugins = {
    pluginList: [],
    runHooks() {},
    Plugin: class Plugin {},
}

const regex = /(^$|[ ="\\])/
const escapeReplaceRegex = /["\\]/g

function stringify(obj) {
    let str = ''
    let key
    for (key in obj) {
        let v = obj[key]
        if (v == null) {
            str += `${key}="" `
            continue
        }
        v = v.toString()
        if (regex.test(v)) {
            str += `${key}="${v.replace(escapeReplaceRegex, '\\$&')}" `
        } else {
            str += `${key}=${v} `
        }
    }
    return str.trim()
}

const logger = {}

logger.levels = {
    DATA: 9,
    PROTOCOL: 8,
    DEBUG: 7,
    INFO: 6,
    NOTICE: 5,
    WARN: 4,
    ERROR: 3,
    CRIT: 2,
    ALERT: 1,
    EMERG: 0,
}
const levelNames = Object.keys(logger.levels)

for (const le in logger.levels) {
    logger.levels[`LOG${le}`] = logger.levels[le]
    logger[`LOG${le}`] = logger.levels[le]
}

logger.formats = {
    DEFAULT: 'DEFAULT',
    LOGFMT: 'LOGFMT',
    JSON: 'JSON',
}

logger.loglevel = logger.levels.WARN
logger.format = logger.formats.DEFAULT
logger.timestamps = false
logger.deferredLogs = []
logger.name = 'logger'

logger.colors = {
    DATA: 'green',
    PROTOCOL: 'green',
    DEBUG: 'grey',
    INFO: 'cyan',
    NOTICE: 'blue',
    WARN: 'red',
    ERROR: 'red',
    CRIT: 'red',
    ALERT: 'red',
    EMERG: 'red',
}

const stdoutIsTty = tty.isatty(process.stdout.fd)

logger._init = function () {
    this.loadLogIni()
    this._initLoglevel()
    this._initTimestamps()
}

logger.loadLogIni = function () {
    this.cfg = config.get(
        'log.ini',
        {
            booleans: ['+main.timestamps'],
        },
        () => {
            this.loadLogIni()
        },
    )

    this.setLoglevel(this.cfg.main.level)
    this.setTimestamps(this.cfg.main.timestamps)
    this.setFormat(this.cfg.main.format)
}

logger.colorize = (color, str) => {
    if (!util.inspect.colors[color]) {
        return str
    } // unknown color
    return `\u001b[${util.inspect.colors[color][0]}m${str}\u001b[${util.inspect.colors[color][1]}m`
}

logger.dumpLogs = (cb) => {
    while (logger.deferredLogs.length > 0) {
        const logItem = logger.deferredLogs.shift()
        plugins.runHooks('log', logger, logItem)
    }
    // Run callback after flush
    if (cb) process.stdout.write('', cb)
    return true
}

logger.dumpAndExit = function (code) {
    this.dumpLogs(() => {
        if (typeof code === 'function') return code()
        process.exit(code)
    })
}

logger.log = (level, data, logobj) => {
    if (level === 'PROTOCOL') {
        data = data.replace(/\n/g, '\\n')
    }
    data = data.replace(/\r/g, '\\r').replace(/\n$/, '')

    const item = { level, data, obj: logobj }

    // buffer until plugins are loaded
    const emptyPluginList = !plugins || (Array.isArray(plugins.pluginList) && !plugins.pluginList.length)
    if (emptyPluginList) {
        logger.deferredLogs.push(item)
        return true
    }

    // process buffered logs
    while (logger.deferredLogs.length > 0) {
        const logItem = logger.deferredLogs.shift()
        plugins.runHooks('log', logger, logItem)
    }

    plugins.runHooks('log', logger, item)
    return true
}

logger.logRespond = (retval, msg, data) => {
    // any other return code is irrelevant
    if (retval !== constants.cont) return false

    let timestampString = ''
    if (logger.timestamps) timestampString = `${new Date().toISOString()} `

    const color = logger.colors[data.level]
    if (color && stdoutIsTty) {
        process.stdout.write(`${timestampString}${logger.colorize(color, data.data)}\n`)
    } else {
        process.stdout.write(`${timestampString}${data.data}\n`)
    }

    return true
}

logger.setLoglevel = function (level) {
    if (level === undefined || level === null) return

    const loglevelNum = parseInt(level)
    if (typeof level === 'string') {
        this.log('INFO', `loglevel: ${level.toUpperCase()}`)
        logger.loglevel = logger.levels[level.toUpperCase()]
    } else {
        logger.loglevel = loglevelNum
    }

    if (!Number.isInteger(logger.loglevel)) {
        this.log('WARN', `invalid loglevel: ${level} defaulting to LOGWARN`)
        logger.loglevel = logger.levels.WARN
    }
}

logger.setFormat = function (format) {
    if (format) {
        logger.format = logger.formats[format.toUpperCase()]
        this.log('INFO', `log format: ${format.toUpperCase()}`)
    } else {
        logger.format = null
    }
    if (!logger.format) {
        this.log('WARN', `invalid log format: ${format} defaulting to DEFAULT`)
        logger.format = logger.formats.DEFAULT
    }
}

logger._initLoglevel = function () {
    const _loglevel = config.get('loglevel', 'value', () => {
        this._initLoglevel()
    })

    this.setLoglevel(_loglevel)
}

logger.wouldLog = (level) => {
    if (logger.loglevel < level) return false
    return true
}

logger.setTimestamps = (value) => {
    logger.timestamps = !!value
}

logger._initTimestamps = function () {
    const _timestamps = config.get('log_timestamps', 'value', () => {
        this._initTimestamps()
    })

    // If we've already been toggled to true by the cfg, we should respect this.
    this.setTimestamps(logger.timestamps || _timestamps)
}

logger._init()

logger.logIfLevel = (level, key, origin) =>
    function () {
        if (logger.loglevel < logger[key]) return

        let logobj = {
            level,
            uuid: '-',
            origin: origin || 'core',
            message: '',
        }

        for (const data of arguments) {
            if (typeof data !== 'object') {
                logobj.message += data
                continue
            }
            if (!data) continue

            // if the object is a connection, add the connection id
            if (data.constructor?.name === 'Connection') {
                logobj.uuid = data.uuid
                if (data.tranCount > 0) logobj.uuid += `.${data.tranCount}`
            } else if (data instanceof plugins.Plugin) {
                logobj.origin = data.name
            } else if (Object.hasOwn(data, 'name')) {
                // outbound
                logobj.origin = data.name
                if (Object.hasOwn(data, 'uuid')) logobj.uuid = data.uuid
                if (data.todo?.uuid) logobj.uuid = data.todo.uuid // outbound/hmail
            } else if (logger.format === logger.formats.LOGFMT && data.constructor === Object) {
                logobj = { ...logobj, ...data }
            } else if (logger.format === logger.formats.JSON && data.constructor === Object) {
                logobj = { ...logobj, ...data }
            } else if (Object.hasOwn(data, 'uuid')) {
                // outbound/client-pool
                logobj.uuid = data.uuid
            } else if (data.constructor === Object) {
                if (!logobj.message.endsWith(' ')) logobj.message += ' '
                logobj.message += stringify(data)
            } else {
                logobj.message += util.inspect(data)
            }
        }

        switch (logger.format) {
            case logger.formats.LOGFMT:
                logger.log(level, stringify(logobj))
                break
            case logger.formats.JSON:
                logger.log(level, JSON.stringify(logobj))
                break
            case logger.formats.DEFAULT:
            default:
                logger.log(level, `[${logobj.level}] [${logobj.uuid}] [${logobj.origin}] ${logobj.message}`)
        }
        return true
    }

logger.addLogMethods = (object, logName) => {
    if (!object) return

    if (typeof object === 'function') {
        // add logging methods to class prototypes (Connection, Plugin, etc.)

        for (const level of levelNames.map((l) => l.toLowerCase())) {
            object.prototype[`log${level}`] = (function (level) {
                return function () {
                    logger[level].apply(logger, [this, ...arguments])
                }
            })(`log${level}`)
        }
    } else if (typeof object === 'object') {
        // add logging methods to objects

        for (const level of levelNames) {
            // objects gets log function names: loginfo, logwarn, logdebug, ...
            const fnNames = [`log${level.toLowerCase()}`]

            // logger also gets short names
            if (Object.hasOwn(object, 'name') && object.name === 'logger') {
                fnNames.push(level.toLowerCase())
            }

            for (const fnName of fnNames) {
                if (Object.hasOwn(object, fnName)) continue // already added
                object[fnName] = logger.logIfLevel(level, `LOG${level}`, logName)
            }
        }
    }
}

logger.addLogMethods(logger)

// plugins.ts injects itself after initialization. This replaces the lazy
// CommonJS cycle, which ESM cannot reproduce with a synchronous require.
logger.setPlugins = (value) => {
    plugins = value
}

export default logger
export const setPlugins = logger.setPlugins
