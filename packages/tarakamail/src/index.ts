#!/usr/bin/env node
import { createRequire as __createRequire } from 'node:module'
import { fileURLToPath as __fileURLToPath } from 'node:url'
import { dirname as __pathDirname } from 'node:path'
import * as __cjsImport0 from './registry'
import * as __cjsImport1 from '@tarakamail/core/logger'
import * as __cjsImport2 from '@tarakamail/core/server'
import * as __cjsImport3 from '@tarakamail/utils'

const __nativeRequire = __createRequire(import.meta.url)
const require = (specifier) => {
  switch (specifier) {
    case './registry': return __cjsImport0.default ?? __cjsImport0
    case '@tarakamail/core/logger': return __cjsImport1.default ?? __cjsImport1
    case '@tarakamail/core/server': return __cjsImport2.default ?? __cjsImport2
    case '@tarakamail/utils': return __cjsImport3.default ?? __cjsImport3
    default: {
      const loaded = __nativeRequire(specifier)
      return loaded?.default ?? loaded
    }
  }
}
require.resolve = __nativeRequire.resolve
require.cache = __nativeRequire.cache
require.main = __nativeRequire.main
require.extensions = __nativeRequire.extensions
const module = { exports: {} }
const exports = module.exports
const __filename = __fileURLToPath(import.meta.url)
const __dirname = __pathDirname(__filename)
'use strict'
const path = require('path')
const makePathJoin = () => path.join(process.env.HARAKA, 'node_modules')

if (!process.env.HARAKA) {
    console.warn('WARNING: Not running installed Haraka - command line arguments ignored')
}

// this must be set before "server.js" is loaded
process.env.HARAKA = process.env.HARAKA || path.resolve('.')
try {
    require.paths.push(makePathJoin())
} catch {
    process.env.NODE_PATH = process.env.NODE_PATH ? `${process.env.NODE_PATH}:${makePathJoin()}` : makePathJoin()
    require('module')._initPaths() // Horrible hack
}

const utils = require('@tarakamail/utils')
const logger = require('@tarakamail/core/logger')
const server = require('@tarakamail/core/server')
const builtinPlugins = require('./registry')

exports.version = utils.getVersion(path.resolve(__dirname, '..'))

process.on('uncaughtException', (err) => {
    if (err.stack) {
        for (const line of err.stack.split('\n')) logger.crit(line)
    } else {
        logger.crit(`Caught exception: ${JSON.stringify(err)}`)
    }
    logger.dump_and_exit(1)
})

let shutting_down = false
const signals = ['SIGINT']

if (process.pid === 1) signals.push('SIGTERM')

for (const sig of signals) {
    process.on(sig, () => {
        if (shutting_down) return process.exit(1)
        shutting_down = true
        const [, filename] = process.argv
        process.title = path.basename(filename, '.js')

        logger.notice(`${sig} received`)
        logger.dump_and_exit(() => {
            if (server.cluster?.isMaster) {
                server.performShutdown()
            } else if (!server.cluster) {
                server.performShutdown()
            }
        })
    })
}

process.on('SIGHUP', () => {
    logger.notice('Flushing the temp fail queue')
    server.flushQueue()
})

process.on('exit', () => {
    if (shutting_down) return
    const [, filename] = process.argv
    process.title = path.basename(filename, '.js')

    logger.notice('Shutting down')
    logger.dump_logs()
})

logger.log('NOTICE', `Starting up Haraka version ${exports.version}`)

server.plugins.set_builtin_plugins(builtinPlugins)
await server.createServer()


const __cjsDefault = module.exports
export default __cjsDefault
const __cjsNamed0 = __cjsDefault.version
export { __cjsNamed0 as version }
