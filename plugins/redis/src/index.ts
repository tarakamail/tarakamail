import * as redis from 'redis'

'use strict'
/* global server */


export function register () {
  this.loadRedisIni()

  // another plugin has called us with: inherits('@tarakamail/plugin-redis')
  if (this.name !== 'redis') return

  // register when 'redis' is declared in config/plugins
  this.registerHook('init_master', 'init_redis_shared')
  this.registerHook('init_child', 'init_redis_shared')
}

const defaultSocket = Object.freeze({ host: '127.0.0.1', port: '6379' })
const socketOpts = [
  'host',
  'port',
  'path',
  'tls',
  'connectTimeout',
  'noDelay',
  'keepAlive',
  'reconnectStrategy',
]

// Normalize one endpoint section (server, pubsub, or a merged plugin [redis]).
// Pure: returns a fresh object. Promotes legacy top-level fields into .socket.
export function normalizeEndpoint(section = {}, opts = {}) {
  const merged = { ...opts, ...section }
  const socket = { ...defaultSocket, ...merged.socket }

  if (merged.ip && !merged.host) merged.host = merged.ip // legacy: ip → host
  delete merged.ip

  const rest = {}
  for (const [k, v] of Object.entries(merged)) {
    if (k === 'socket') continue
    if (socketOpts.includes(k)) {
      if (v != null && v !== '') socket[k] = v
    } else {
      rest[k] = v
    }
  }
  return { ...rest, socket }
}

// Normalize the whole redis.ini blob. Pure: returns a fresh object so the
// caller cannot accidentally mutate @tarakamail/config's cached value.
export function normalizeRedisIni(raw = {}) {
  const out = {
    main: { ...raw.main },
    opts: { ...raw.opts },
    server: normalizeEndpoint(raw.server, raw.opts),
    pubsub: normalizeEndpoint(raw.pubsub, raw.opts),
  }
  // legacy: top-level db → database. Keep both when both are set.
  if (raw.database !== undefined) out.database = raw.database
  else if (raw.db !== undefined) out.database = raw.db
  if (raw.db !== undefined && raw.database !== undefined) out.db = raw.db
  return out
}

export function loadRedisIni () {
  // store redis cfg at redisCfg, to avoid conflicting with plugins that
  // inherit this plugin and have *their* config at plugin.cfg
  this.redisCfg = normalizeRedisIni(
    this.config.get('redis.ini', () => this.loadRedisIni()),
  )
}

export function mergeRedisIni () {
  if (!this.cfg) this.cfg = {} // no <plugin>.ini loaded?
  if (!this.cfg.redis) this.cfg.redis = {} // no [redis] in <plugin>.ini file
  if (!this.redisCfg) this.loadRedisIni()

  this.cfg.redis = normalizeEndpoint({
    ...this.redisCfg.server,
    ...this.cfg.redis,
  })

  if (this.cfg.redis.db && !this.cfg.redis.database) {
    this.cfg.redis.database = this.cfg.redis.db
    delete this.cfg.redis.db
  }
}

export async function initRedisShared (next, server) {
  this.redisServer = server
  // server-wide redis, shared by plugins that don't specify a db ID.
  if (!server.notes.redis) {
    try {
      server.notes.redis = await this.getRedisClient(this.redisCfg.server)
    } catch (e) {
      this.logerror(`Redis error: ${e.message}`)
    }
    return next()
  }

  try {
    await server.notes.redis.ping()
    this.loginfo('already connected')
  } catch (e) {
    this.logerror(`Redis error: ${e.message}`)
  }
  next()
}

export async function initRedisPlugin (next, server) {
  // this function is called by plugins at init_*, to establish their
  // shared or unique redis db handle.

  // for tests that do not load a shared config
  if (!this.cfg) {
    this.cfg = { redis: {} }
    if (this.redisCfg)
      this.cfg.redis = JSON.parse(JSON.stringify(this.redisCfg))
  }
  if (!server) server = { notes: {} }
  this.redisServer = server

  const pidb = this.cfg.redis.database
  if (server.notes.redis) {
    // server-wide redis is available
    // and the DB not specified or is the same as server-wide
    if (pidb === undefined || pidb === this.redisCfg.server.database) {
      server.loginfo(this, 'using server.notes.redis')
      this.db = server.notes.redis
      return next()
    }
  }

  try {
    this.db = await this.getRedisClient(this.cfg.redis)
  } catch (e) {
    this.logerror(`Redis error: ${e.message}`)
  }
  next()
}

export function shutdown () {
  if (this.db) this.db.quit()

  const server = this.redisServer ?? this.server
  if (
    server &&
    server.notes &&
    server.notes.redis &&
    server.notes.redis.isOpen
  ) {
    server.notes.redis.quit()
  }
}

export async function redisPing () {
  this.redisPings = false
  if (!this.db) throw new Error('redis not initialized')

  const r = await this.db.ping()
  if (r !== 'PONG') throw new Error('not PONG')
  this.redisPings = true

  return true
}

function getUriStr(client, opts) {
  let msg = `redis://${opts?.socket?.host}:${opts?.socket?.port}`
  if (opts?.database) msg += `/${opts?.database}`
  if (client?.serverInfo?.redisVersion) {
    msg += `\tv${client?.serverInfo?.redisVersion}`
  }
  return msg
}

export async function getRedisClient (opts) {
  const client = redis.createClient(opts)

  let urlStr

  client
    .on('error', (err) => {
      this.logerror(err.message)
    })
    .on('end', () => {
      this.loginfo(`Disconnected from ${urlStr}`)
    })

  try {
    await client.connect()

    if (opts?.database) client.dbid = opts?.database

    client.serverInfo = await client.info()
    urlStr = getUriStr(client, opts)
    this.loginfo(`connected to ${urlStr}`)

    return client
  } catch (e) {
    this.logerror(`Redis connect failed: ${e.message}`)
    throw e
  }
}

export function getRedisPubChannel (conn) {
  return `result-${conn.transaction ? conn.transaction.uuid : conn.uuid}`
}

export function getRedisSubChannel (conn) {
  return `result-${conn.uuid}*`
}

// formerly used by pi-watch
export async function redisSubscribePattern (pattern, onMessage) {
  if (this.redis) return // already subscribed?

  this.redis = redis.createClient(this.redisCfg.pubsub)
  this.redis.on('error', (err) => {
    this.logerror(err.message)
  })
  await this.redis.connect()

  await this.redis.pSubscribe(pattern, onMessage)
  this.logdebug(this, `pSubscribed to ${pattern}`)
}

// the next two functions are use by pi-karma
export async function redisSubscribe (connection, onMessage) {
  if (connection.notes.redis) {
    connection.logdebug(this, `redis already subscribed`)
    return // another plugin has already called this.
  }

  const timer = setTimeout(() => {
    connection.logerror('redis subscribe timed out')
  }, 3 * 1000)

  connection.notes.redis = redis.createClient(this.redisCfg.pubsub)
  connection.notes.redis.on('error', (err) => {
    this.logerror(err.message)
  })
  await connection.notes.redis.connect()

  clearTimeout(timer)

  const pattern = this.getRedisSubChannel(connection)
  connection.notes.redis.pSubscribe(pattern, onMessage)
  connection.logdebug(this, `pSubscribed to ${pattern}`)
}

export async function redisUnsubscribe (connection) {
  if (!connection.notes.redis) {
    connection.logerror(this, `redis_unsubscribe called when no redis`)
    return
  }

  const pattern = this.getRedisSubChannel(connection)
  try {
    await connection.notes.redis.pUnsubscribe(pattern)
    connection.logdebug(this, `unsubscribed from ${pattern}`)
    await connection.notes.redis.quit()
  } catch (err) {
    connection.logerror(this, `redis_unsubscribe error: ${err.message}`)
  }
  connection.notes.redis = null
}

const plugin = { getRedisClient, getRedisPubChannel, getRedisSubChannel, initRedisPlugin, initRedisShared, loadRedisIni, mergeRedisIni, normalizeEndpoint, normalizeRedisIni, redisPing, redisSubscribe, redisSubscribePattern, redisUnsubscribe, register, shutdown }
export default plugin
