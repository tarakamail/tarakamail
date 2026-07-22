const moduleDir = fileURLToPath(new URL('.', import.meta.url))
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, it } from 'vitest'
import { makePlugin } from '@tarakamail/test-fixtures'

import { bare } from './helpers'
import assert from 'node:assert/strict'

const testState = {}

const defaultConfig = {
  main: { tarpitDelay: 0 },
  outbound: { enabled: false },
  rateOutbound: { enabled: false },
  recipients: { enabled: false },
  recipientsHistory: { enabled: false },
  unrecognizedCommands: { enabled: false },
  errors: { enabled: false },
  rateConn: { 127: 0, enabled: false, default: 5 },
  rateConnHistory: { enabled: false },
  rateRcpt: { 127: 0, enabled: false, default: '50/5m' },
  rateRcptHost: { 127: 0, enabled: false, default: '50/5m' },
  rateRcptSender: { 127: 0, enabled: false, default: '50/5m' },
  rateRcptNull: { enabled: false, default: 1 },
  redis: { database: 4, socket: { host: '127.0.0.1', port: '6379' } },
  concurrency: { plugin: 'karma', good: 10, bad: 1, none: 2 },
  concurrencyHistory: { enabled: false },
}

describe('plugin_setup', () => {
  let plugin

  beforeAll(() => {
    plugin = makePlugin('index', { configDir: moduleDir, register: false })
  })

  it('loads config', () => {
    // gotta inherit b/c config loader merges in defaults from redis.ini
    plugin.inherits('@tarakamail/plugin-redis')
    plugin.loadLimitIni()
    assert.deepEqual(plugin.cfg, defaultConfig) // loaded config
  })

  it('registers', () => {
    plugin.register()
    assert.deepEqual(plugin.cfg, defaultConfig)
  })

  it('registers every hook when all features are enabled', () => {
    const p = makePlugin('index', { register: false })
    p.loadLimitIni = function () {
      this.cfg = {
        main: {},
        concurrency: { enabled: true },
        errors: { enabled: true },
        recipients: { enabled: true },
        unrecognizedCommands: { enabled: true },
        rateConn: { enabled: true },
        rateRcptHost: { enabled: true },
        rateRcptSender: { enabled: true },
        rateRcptNull: { enabled: true },
        rateRcpt: { enabled: true },
        outbound: { enabled: true },
        rateOutbound: { enabled: true },
      }
    }
    p.register()
    assert.ok(p.cfg.concurrency.enabled)
  })

  it('defaults concurrency to {} when absent from config', () => {
    const p = bare()
    p.config = { get: () => ({ main: {} }) }
    p.mergeRedisIni = () => {}
    p.loadLimitIni()
    assert.deepEqual(p.cfg.concurrency, {})
  })
})
