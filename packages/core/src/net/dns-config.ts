import { Resolver } from 'node:dns/promises'
import configModule from '@tarakamail/config'

const api = {}


// Export config so it can be overridden by tests or set by main module
api.config = configModule

let dnsResolver = null

// ESM modules cannot be evicted from require.cache. This explicit reset keeps
// the old reload-oriented test and embedding use case available.
api.resetDnsResolver = function () {
  dnsResolver = null
}

function createDnsResolver() {
  const cfg = api.config.get('net-utils.ini', 'ini') || {}
  return new Resolver({
    timeout: cfg.dns?.timeout || 25000,
    tries: cfg.dns?.tries || 1,
  })
}

api.getDnsResolver = function () {
  if (!dnsResolver) {
    dnsResolver = createDnsResolver()
    api.config.get('net-utils.ini', 'ini', () => {
      dnsResolver = createDnsResolver()
    })
  }
  return dnsResolver
}

export default api
export const config = api.config
export const getDnsResolver = api.getDnsResolver
export const resetDnsResolver = api.resetDnsResolver
