import { createRequire as __createRequire } from 'node:module'
import { fileURLToPath as __fileURLToPath } from 'node:url'
import { dirname as __pathDirname } from 'node:path'
import * as __cjsImport0 from '../logger'
import * as __cjsImport1 from '../tls_socket'
import * as __cjsImport2 from '@tarakamail/config'
import * as __cjsImport3 from '@tarakamail/plugin-redis'

const __nativeRequire = __createRequire(import.meta.url)
const require = (specifier) => {
  switch (specifier) {
    case '../logger': return __cjsImport0.default ?? __cjsImport0
    case '../tls_socket': return __cjsImport1.default ?? __cjsImport1
    case '@tarakamail/config': return __cjsImport2.default ?? __cjsImport2
    case '@tarakamail/plugin-redis': return __cjsImport3.default ?? __cjsImport3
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

const net = require('node:net')

const config = require('@tarakamail/config')
const hkredis = require('@tarakamail/plugin-redis')

const logger = require('../logger')
const tls_socket = require('../tls_socket')

class OutboundTLS {
    constructor() {
        this.config = config
        this.name = 'OutboundTLS'
        logger.add_log_methods(this)
    }

    test_config(tls_config, our_config) {
        tls_socket.config = tls_config
        this.config = our_config
    }

    load_config() {
        const tls_cfg = tls_socket.load_tls_ini({ role: 'client' })
        this.cfg = tls_socket.load_plugin_tls_options(tls_cfg.outbound || {})
        this.cfg.redis = tls_cfg.redis // outbound-only: TLS NO-GO db (don't clone — has methods)
    }

    init(cb) {
        this.load_config()
        // changing this var in-flight won't work
        if (this.cfg.redis && !this.cfg.redis.disable_for_failed_hosts) return cb()
        logger.debug(this, 'Will disable outbound TLS for failing TLS hosts')
        Object.assign(this, hkredis)
        this.merge_redis_ini()
        this.init_redis_plugin(cb)
    }

    get_tls_options(mx) {
        // do NOT set servername to an IP address
        if (net.isIP(mx.exchange)) {
            // when mx.exchange looked up in DNS, from_dns has the hostname
            if (mx.from_dns) return { ...this.cfg, servername: mx.from_dns }
            return { ...this.cfg }
        } else {
            // mx.exchange is a hostname
            return { ...this.cfg, servername: mx.exchange }
        }
    }

    // Check for if host is prohibited from TLS negotiation
    check_tls_nogo(host, cb_ok, cb_nogo) {
        if (!this.cfg.redis.disable_for_failed_hosts) return cb_ok()

        const dbkey = `no_tls|${host}`
        this.db
            .get(dbkey)
            .then((dbr) => {
                dbr ? cb_nogo(dbr) : cb_ok()
            })
            .catch((err) => {
                logger.debug(this, `Redis returned error: ${err}`)
                cb_ok()
            })
    }

    mark_tls_nogo(host, cb) {
        const dbkey = `no_tls|${host}`
        const expiry = this.cfg.redis.disable_expiry || 604800

        if (!this.cfg.redis.disable_for_failed_hosts) return cb()

        logger.notice(this, `TLS connection failed. Marking ${host} as non-TLS for ${expiry} seconds`)

        this.db
            .setEx(dbkey, expiry, new Date().toISOString())
            .then(cb)
            .catch((err) => {
                logger.error(this, `Redis returned error: ${err}`)
            })
    }
}

// this is a singleton
module.exports = new OutboundTLS()


const __cjsDefault = module.exports
export default __cjsDefault
