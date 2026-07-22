import path from 'node:path'
import { createConfig } from '@tarakamail/config'
import { createDiscardOutbound } from './outbound/index'
import { createPluginManager } from './plugins'
import { createServer } from './server'
import { createTlsContext } from './tls-socket'

const requiredAbsolutePath = (options, name) => {
  const value = options?.[name]
  if (!value || !path.isAbsolute(value)) {
    throw new TypeError(`createRuntime requires an absolute ${name}`)
  }
  return value
}

export function createRuntime(options = {}) {
  const installRoot = requiredAbsolutePath(options, 'installRoot')
  const configDir = requiredAbsolutePath(options, 'configDir')
  if (!Array.isArray(options.pluginSearchRoots)) {
    throw new TypeError('createRuntime requires pluginSearchRoots')
  }
  for (const root of options.pluginSearchRoots) {
    if (!path.isAbsolute(root)) throw new TypeError('pluginSearchRoots must contain absolute paths')
  }
  if (!options.serviceFactories) throw new TypeError('createRuntime requires serviceFactories')

  const platform = options.platform ?? process
  const scheduler = options.scheduler
  const config = createConfig({
    configDir,
    overridesDir: options.configOverridesDir,
    cache: options.config?.cache,
    watch: options.config?.watch,
    allowJsFallback: options.config?.allowJsFallback,
    jsContext: options.config?.jsContext,
    scheduler,
  })
  const tls = createTlsContext({ config, logger: options.logger })
  const plugins = createPluginManager({
    installRoot,
    config,
    overridesDir: options.overridesDir ?? installRoot,
    pluginSearchRoots: options.pluginSearchRoots,
    platform,
    scheduler,
    environment: options.environment ?? options.spawnEnvironment ?? {},
  })
  const outbound =
    options.outbound ??
    options.outboundFactory?.({ config, tls, plugins, platform, services: options.serviceFactories }) ??
    createDiscardOutbound()
  const server = createServer({
    installRoot,
    invocationDir: options.invocationDir ?? installRoot,
    config,
    tls,
    outbound,
    plugins,
    platform,
    scheduler,
    cluster: options.cluster,
    logger: options.logger,
    spawnEnvironment: options.spawnEnvironment,
    daemonized: options.daemonized,
    clusterMasterPid: options.clusterMasterPid,
    loadConfig: false,
  })
  plugins.server = server

  let started = false
  let closed = false
  const runtime = {
    config,
    plugins,
    tls,
    outbound,
    server,
    services: options.serviceFactories,
    async start(params = {}) {
      if (closed) throw new Error('runtime is closed')
      if (started) return runtime
      await server.start(params)
      started = true
      return runtime
    },
    async close() {
      if (closed) return
      await server.close()
      config.close()
      closed = true
      started = false
    },
  }
  return runtime
}
