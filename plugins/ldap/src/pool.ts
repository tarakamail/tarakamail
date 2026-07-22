import ldap from 'ldapjs'

class LdapPool {
  constructor(config) {
    this._setConfig(config)
    this.pool = { servers: [] }
  }

  _setConfig(config = {}) {
    if (config.main === undefined) config.main = {}
    this.config = {
      servers: config.main.server || ['ldap://localhost:389'],
      timeout: config.main.timeout,
      tlsEnabled: config.main.tlsEnabled || false,
      tlsRejectunauthorized: config.main.tlsRejectunauthorized,
      scope: config.main.scope || 'sub',
      binddn: config.main.binddn,
      bindpw: config.main.bindpw,
      basedn: config.main.basedn,
      aliases: config.aliases,
      authn: config.authn,
      authz: config.authz,
      rcptTo: config.rcptTo,
    }
    return this.config
  }

  _getLdapjsConfig() {
    const config = {
      url: this.config.servers.shift(),
      timeout: this.config.timeout,
    }
    this.config.servers.push(config.url)
    if (this.config.tlsRejectunauthorized !== undefined) {
      config.tlsOptions = {
        rejectUnauthorized: this.config.tlsRejectunauthorized,
      }
    }
    return config
  }

  _createClient(next) {
    const client = ldap.createClient(this._getLdapjsConfig())

    client.on('connectError', (err) => {
      console.error(err)
    })

    client.on('error', (err) => {
      console.error(err)
    })

    if (!this.config.tlsEnabled) return next(null, client)

    client.starttls(
      { rejectUnauthorized: this.config.tlsRejectunauthorized },
      null,
      (err) => {
      if (err) return next(err)
      next(null, client)
      },
    )
  }

  close(next) {
    if (this.pool.servers.length <= 0) return next()

    const clients = this.pool.servers.splice(0, this.pool.servers.length)
    Promise.all(
      clients.map(
        (client) =>
          new Promise((resolve) => {
            try {
              client.unbind((err) => resolve(err || null))
            } catch (e) {
              resolve(e)
            }
          }),
      ),
    ).then((errs) => next(errs.find((e) => e) || undefined))
  }

  _bindDefault(next) {
    const cfg = this.config

    this._createClient((err, client) => {
      if (err) return next(err)

      if (cfg.binddn && cfg.bindpw) {
        client.bind(cfg.binddn, cfg.bindpw, (err2) => {
          next(err2, client)
        })
      } else {
        next(null, client)
      }
    })
  }

  get(next) {
    const pool = this.pool

    if (pool.servers.length >= this.config.servers.length) {
      // shift and push for round-robin
      const client = pool.servers.shift()
      pool.servers.push(client)
      return next(null, client)
    }

    this._bindDefault((err, client) => {
      if (!err && client) pool.servers.push(client)
      next(err, client)
    })
  }
}

export { LdapPool }

const defaultExport = { LdapPool }
export default defaultExport
