import path from 'node:path'

const enabled = (value: string | undefined) => value === '1' || value === 'true' || value === 'yes'

export interface RuntimeEnvironment {
  HARAKA?: string
  harakaTestDir?: string
  harakaQueueDir?: string
  nodeEnv?: string
  withoutConfigCache?: string
  harakaJsConfig?: string
  maxHeaderSize?: string
  yesReallyDoDiscard?: string
  harakaLogsSuppress?: string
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
  const requestedRoot = env.harakaTestDir ?? env.HARAKA
  const installRoot = requestedRoot ? path.resolve(invocationRoot, requestedRoot) : invocationRoot
  const parsedMaxHeaderSize = env.maxHeaderSize ? Number.parseInt(env.maxHeaderSize, 10) : undefined

  return {
    installRoot,
    configDir: path.join(installRoot, 'config'),
    queueDir: env.harakaQueueDir
      ? path.resolve(invocationRoot, env.harakaQueueDir)
      : path.join(installRoot, 'queue'),
    pluginSearchRoots: [path.join(installRoot, 'plugins'), path.join(installRoot, 'node_modules')],
    config: {
      cache: !enabled(env.withoutConfigCache),
      allowJsFallback: enabled(env.harakaJsConfig),
    },
    nodeEnv: env.nodeEnv,
    maxHeaderSize:
      parsedMaxHeaderSize !== undefined && Number.isFinite(parsedMaxHeaderSize)
        ? parsedMaxHeaderSize
        : undefined,
    allowDiscard: enabled(env.yesReallyDoDiscard),
    suppressLogs: enabled(env.harakaLogsSuppress),
  }
}
