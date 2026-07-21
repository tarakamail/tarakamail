#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRuntime } from '@tarakamail/core/runtime'
import logger from '@tarakamail/core/logger'
import utils from '@tarakamail/utils'
import tld from '@tarakamail/tld'
import { builtinPlugins } from './registry'
import { runtimeOptionsFromEnvironment } from './runtime-options'
export { runtimeOptionsFromEnvironment } from './runtime-options'
export type { RuntimeEnvironment, RuntimeOptionsFromEnvironment } from './runtime-options'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

if (!process.env.HARAKA && !process.env.HARAKA_TEST_DIR) {
  console.warn('WARNING: Not running installed Haraka - command line arguments ignored')
}

const runtimeOptions = runtimeOptionsFromEnvironment(process.env, process.cwd())
fs.mkdirSync(runtimeOptions.queueDir, { recursive: true })
tld.set_log_suppressed(runtimeOptions.suppressLogs)
export const runtime = createRuntime({
  ...runtimeOptions,
  serviceFactories: {},
  config: { ...runtimeOptions.config, watch: true },
  platform: process,
  environment: { ...process.env },
  spawnEnvironment: { ...process.env },
})
const { server } = runtime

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
await runtime.start()

export default { runtime, version }
