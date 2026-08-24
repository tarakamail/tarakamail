#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRuntime } from '@tarakamail/core/runtime'
import logger from '@tarakamail/core/logger'
import utils from '@tarakamail/core/utils'
import tld from '@tarakamail/core/tld'
import { createOutboundRuntime } from '@tarakamail/outbound'
import { builtinPlugins } from './registry'
import { runtimeOptionsFromEnvironment } from './runtime-options'
export { runtimeOptionsFromEnvironment } from './runtime-options'
export type { RuntimeEnvironment, RuntimeOptionsFromEnvironment } from './runtime-options'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

if (!process.env.HARAKA && !process.env.harakaTestDir) {
  console.warn('WARNING: Not running installed TarakaMail - command line arguments ignored')
}

const runtimeOptions = runtimeOptionsFromEnvironment(process.env, process.cwd())
fs.mkdirSync(runtimeOptions.queueDir, { recursive: true })
tld.setLogSuppressed(runtimeOptions.suppressLogs)
export const runtime = createRuntime({
  ...runtimeOptions,
  serviceFactories: {},
  config: { ...runtimeOptions.config, watch: true },
  platform: process,
  environment: { ...process.env },
  spawnEnvironment: { ...process.env },
  outboundFactory: (context) =>
    createOutboundRuntime({ ...context, queueDir: runtimeOptions.queueDir }),
})
const { server } = runtime

export const version = utils.getVersion(path.resolve(__dirname, '..'))

process.on('uncaughtException', (err) => {
  if (err.stack) {
    for (const line of err.stack.split('\n')) logger.crit(line)
  } else {
    logger.crit(`Caught exception: ${JSON.stringify(err)}`)
  }
  logger.dumpAndExit(1)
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
    logger.dumpAndExit(() => {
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
  logger.dumpLogs()
})

logger.log('NOTICE', `Starting up TarakaMail version ${version}`)

server.plugins.setBuiltinPlugins(builtinPlugins)
await runtime.start()

export default { runtime, version }
