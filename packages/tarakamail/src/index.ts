#!/usr/bin/env node
import Module from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import utils from '@tarakamail/utils'
import { builtinPlugins } from './registry'
export { runtimeOptionsFromEnvironment } from './runtime-options'
export type { RuntimeEnvironment, RuntimeOptionsFromEnvironment } from './runtime-options'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

if (!process.env.HARAKA) {
  console.warn('WARNING: Not running installed Haraka - command line arguments ignored')
}

// This must be set before core reads configuration during module evaluation.
process.env.HARAKA ||= path.resolve('.')
const localModules = path.join(process.env.HARAKA, 'node_modules')
process.env.NODE_PATH = process.env.NODE_PATH ? `${process.env.NODE_PATH}:${localModules}` : localModules
Module._initPaths()

const [{ default: logger }, { default: server }] = await Promise.all([
  import('@tarakamail/core/logger'),
  import('@tarakamail/core/server'),
])

export const version = utils.getVersion(path.resolve(__dirname, '..'))

process.on('uncaughtException', (err) => {
  if (err.stack) {
    for (const line of err.stack.split('\n')) logger.crit(line)
  } else {
    logger.crit(`Caught exception: ${JSON.stringify(err)}`)
  }
  logger.dump_and_exit(1)
})

let shuttingDown = false
const signals = ['SIGINT']

if (process.pid === 1) signals.push('SIGTERM')

for (const signal of signals) {
  process.on(signal, () => {
    if (shuttingDown) return process.exit(1)
    shuttingDown = true
    const [, filename] = process.argv
    process.title = path.basename(filename, '.js')

    logger.notice(`${signal} received`)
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
  if (shuttingDown) return
  const [, filename] = process.argv
  process.title = path.basename(filename, '.js')

  logger.notice('Shutting down')
  logger.dump_logs()
})

logger.log('NOTICE', `Starting up Haraka version ${version}`)

server.plugins.set_builtin_plugins(builtinPlugins)
await server.createServer()

export default { version }
