const outboundKey = (host) => `tls-no-go:outbound:${host}`
const inboundKey = (host) => `tls-no-go:inbound:${host}`

export function register() {
  this.inherits('@tarakamail/plugin-redis')
  this.loadTlsCacheIni()
  this.registerHook('init_master', 'initTlsCacheRedis')
  this.registerHook('init_child', 'initTlsCacheRedis')
  // Must complete before plugin-tls decides whether to advertise STARTTLS.
  this.registerHook('capabilities', 'checkInboundTlsCache', -10)
  this.registerHook('disconnect', 'recordInboundTlsFailure')
  this.registerHook('outbound_tls_check', 'checkOutboundTlsCache')
  this.registerHook('outbound_tls_failed', 'recordOutboundTlsFailure')
}

export function loadTlsCacheIni() {
  this.cfg = this.config.get('tls_cache.ini', {
    booleans: [],
  }, () => this.loadTlsCacheIni())
}

export function initTlsCacheRedis(next, server) {
  this.mergeRedisIni()
  this.initRedisPlugin(next, server)
}

export function checkInboundTlsCache(next, connection) {
  if (!this.db || !connection?.remote?.ip) return next()
  this.db.get(inboundKey(connection.remote.ip)).then((value) => {
    if (value) connection.notes.tlsCacheSkip = value
    next()
  }).catch((err) => {
    this.logdebug(`TLS cache read failed: ${err.message}`)
    next()
  })
}

export function recordInboundTlsFailure(next, connection) {
  const failure = connection?.notes?.tlsCacheFailure
  if (!this.db || !failure?.host) return next()
  const ttl = this.cfg.main.inboundTtl || 3600
  this.db.setEx(inboundKey(failure.host), ttl, failure.at).catch((err) => this.logdebug(`TLS cache write failed: ${err.message}`)).finally(next)
}

export function checkOutboundTlsCache(next, _hmail, attempt) {
  if (!this.db || !attempt?.host) return next()
  this.db.get(outboundKey(attempt.host)).then((value) => {
    if (value) {
      attempt.skip = true
      attempt.skipReason = `cached TLS failure at ${value}`
    }
    next()
  }).catch((err) => {
    this.logdebug(`TLS cache read failed: ${err.message}`)
    next()
  })
}

export function recordOutboundTlsFailure(next, _hmail, attempt) {
  if (!this.db || !attempt?.host) return next()
  const ttl = this.cfg.main.outboundTtl || 604800
  this.db.setEx(outboundKey(attempt.host), ttl, new Date().toISOString()).catch((err) => this.logdebug(`TLS cache write failed: ${err.message}`)).finally(next)
}

const plugin = { checkInboundTlsCache, checkOutboundTlsCache, initTlsCacheRedis, loadTlsCacheIni, recordInboundTlsFailure, recordOutboundTlsFailure, register }
export default plugin
