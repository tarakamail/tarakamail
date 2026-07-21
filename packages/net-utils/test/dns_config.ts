import { createRequire as __createRequire } from 'node:module'
import { fileURLToPath as __fileURLToPath } from 'node:url'
import { dirname as __pathDirname } from 'node:path'
import * as __cjsImport0 from '../src/lib/dns_config'

const __nativeRequire = __createRequire(import.meta.url)
const require = (specifier) => {
  switch (specifier) {
    case '../src/lib/dns_config': return __cjsImport0.default ?? __cjsImport0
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

const assert = require('node:assert')
const { Resolver } = require('node:dns').promises
const { describe, it, beforeEach } = require('node:test')

describe('dns_config', () => {
  let dnsConfig

  beforeEach(() => {
    dnsConfig = require('../src/lib/dns_config')
    dnsConfig.resetDnsResolver()
  })

  function mockConfig(dnsSection) {
    dnsConfig.config = {
      get: (filename, type, cb) => {
        if (cb) cb()
        return dnsSection !== undefined ? { dns: dnsSection } : undefined
      },
    }
  }

  it('creates a Resolver with defaults when no config file exists', function () {
    mockConfig(undefined)
    assert.ok(dnsConfig.getDnsResolver() instanceof Resolver)
  })

  it('creates a Resolver with a custom timeout and tries', function () {
    mockConfig({ timeout: 5000, tries: 3 })
    assert.ok(dnsConfig.getDnsResolver() instanceof Resolver)
  })

  it('creates a Resolver when the dns section is absent', function () {
    dnsConfig.config = { get: () => ({ other: {} }) }
    assert.ok(dnsConfig.getDnsResolver() instanceof Resolver)
  })

  it('returns the same instance on repeated calls (singleton)', function () {
    mockConfig({ timeout: 5000, tries: 2 })
    assert.strictEqual(dnsConfig.getDnsResolver(), dnsConfig.getDnsResolver())
  })

  it('registers a reload callback', function () {
    let callbackRegistered = false
    dnsConfig.config = {
      get: (filename, type, cb) => {
        if (cb) callbackRegistered = true
        return { dns: { timeout: 5000, tries: 1 } }
      },
    }
    dnsConfig.getDnsResolver()
    assert.ok(callbackRegistered)
  })
})


const __cjsDefault = module.exports
export default __cjsDefault
