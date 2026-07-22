import netModule from 'node:net'
import configModule from '@tarakamail/config'
import loggerModule from '@tarakamail/core/logger'
import tlsSocketmodule from '@tarakamail/core/tls-socket'


const net = netModule

const config = configModule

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
        // TLS cache policy is supplied by ordinary Haraka hooks. Outbound has
        // no Redis or plugin dependency of its own.
    }

    init(cb) {
        this.loadConfig()
        cb()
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

}

// this is a singleton
const outboundTls = new OutboundTLS()
export default outboundTls
