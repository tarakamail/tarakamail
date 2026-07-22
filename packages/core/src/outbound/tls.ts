import netModule from 'node:net'
import configModule from '@tarakamail/config'
import pluginRedismodule from '@tarakamail/plugin-redis'
import loggerModule from '../logger'
import tlsSocketmodule from '../tls_socket'


const net = netModule

const config = configModule
const hkredis = pluginRedismodule

const logger = loggerModule
const tlsSocket = tlsSocketmodule

class OutboundTLS {
    constructor() {
        this.config = config
        this.name = 'OutboundTLS'
        logger.addLogMethods(this)
    }

    testConfig(tlsConfig, ourConfig) {
        tlsSocket.config = tlsConfig
        this.config = ourConfig
    }

    loadConfig() {
        const tlsCfg = tlsSocket.loadTlsIni({ role: 'client' })
        this.cfg = tlsSocket.loadPluginTlsOptions(tlsCfg.outbound || {})
        this.cfg.redis = tlsCfg.redis // outbound-only: TLS NO-GO db (don't clone — has methods)
    }

    init(cb) {
        this.loadConfig()
        // changing this var in-flight won't work
        if (this.cfg.redis && !this.cfg.redis.disableForFailedHosts) return cb()
        logger.debug(this, 'Will disable outbound TLS for failing TLS hosts')
        Object.assign(this, hkredis)
        this.mergeRedisIni()
        this.initRedisPlugin(cb)
    }

    getTlsOptions(mx) {
        // do NOT set servername to an IP address
        if (net.isIP(mx.exchange)) {
            // when mx.exchange looked up in DNS, from_dns has the hostname
            if (mx.fromDns) return { ...this.cfg, servername: mx.fromDns }
            return { ...this.cfg }
        } else {
            // mx.exchange is a hostname
            return { ...this.cfg, servername: mx.exchange }
        }
    }

    // Check for if host is prohibited from TLS negotiation
    checkTlsNogo(host, cbOk, cbNogo) {
        if (!this.cfg.redis.disableForFailedHosts) return cbOk()

        const dbkey = `no_tls|${host}`
        this.db
            .get(dbkey)
            .then((dbr) => {
                dbr ? cbNogo(dbr) : cbOk()
            })
            .catch((err) => {
                logger.debug(this, `Redis returned error: ${err}`)
                cbOk()
            })
    }

    markTlsNogo(host, cb) {
        const dbkey = `no_tls|${host}`
        const expiry = this.cfg.redis.disableExpiry || 604800

        if (!this.cfg.redis.disableForFailedHosts) return cb()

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
const outboundTls = new OutboundTLS()
export default outboundTls
