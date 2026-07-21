import path from 'node:path'

const enabled = (value: string | undefined) => value === '1' || value === 'true' || value === 'yes'

export interface RuntimeEnvironment {
  HARAKA?: string
  HARAKA_TEST_DIR?: string
  HARAKA_QUEUE_DIR?: string
  NODE_ENV?: string
  WITHOUT_CONFIG_CACHE?: string
  HARAKA_JS_CONFIG?: string
  MAX_HEADER_SIZE?: string
  YES_REALLY_DO_DISCARD?: string
  HARAKA_LOGS_SUPPRESS?: string
}

export interface RuntimeOptionsFromEnvironment {
  installRoot: string
  configDir: string
  queueDir: string
  pluginSearchRoots: string[]
  config: { cache: boolean; allowJsFallback: boolean }
  nodeEnv?: string
  maxHeaderSize?: number
  allowDiscard: boolean
  suppressLogs: boolean
}

export function runtimeOptionsFromEnvironment(
  env: RuntimeEnvironment,
  invocationDir: string,
): RuntimeOptionsFromEnvironment {
  const invocationRoot = path.resolve(invocationDir)
  const requestedRoot = env.HARAKA_TEST_DIR ?? env.HARAKA
  const installRoot = requestedRoot ? path.resolve(invocationRoot, requestedRoot) : invocationRoot
  const parsedMaxHeaderSize = env.MAX_HEADER_SIZE ? Number.parseInt(env.MAX_HEADER_SIZE, 10) : undefined

  return {
    installRoot,
    configDir: path.join(installRoot, 'config'),
    queueDir: env.HARAKA_QUEUE_DIR
      ? path.resolve(invocationRoot, env.HARAKA_QUEUE_DIR)
      : path.join(installRoot, 'queue'),
    pluginSearchRoots: [path.join(installRoot, 'plugins'), path.join(installRoot, 'node_modules')],
    config: {
      cache: !enabled(env.WITHOUT_CONFIG_CACHE),
      allowJsFallback: enabled(env.HARAKA_JS_CONFIG),
    },
    nodeEnv: env.NODE_ENV,
    maxHeaderSize:
      parsedMaxHeaderSize !== undefined && Number.isFinite(parsedMaxHeaderSize)
        ? parsedMaxHeaderSize
        : undefined,
    allowDiscard: enabled(env.YES_REALLY_DO_DISCARD),
    suppressLogs: enabled(env.HARAKA_LOGS_SUPPRESS),
  }
}
