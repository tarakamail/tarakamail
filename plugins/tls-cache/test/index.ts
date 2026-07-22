import assert from 'node:assert/strict'
import { describe, it } from 'vitest'

import {
  checkInboundTlsCache,
  checkOutboundTlsCache,
  recordInboundTlsFailure,
  recordOutboundTlsFailure,
} from '../src/index'

const invoke = (fn, context, ...args) =>
  new Promise((resolve) => fn.call(context, resolve, ...args))

describe('tls-cache', () => {
  it('skips outbound TLS when Redis contains a cached failure', async () => {
    const attempt = { host: 'mx.example.test', skip: false }
    const context = { db: { get: async () => '2026-07-22T00:00:00.000Z' }, logdebug() {} }

    await invoke(checkOutboundTlsCache, context, {}, attempt)

    assert.equal(attempt.skip, true)
    assert.match(attempt.skipReason, /cached TLS failure/)
  })

  it('records an outbound TLS failure with the configured TTL', async () => {
    const writes = []
    const context = {
      cfg: { main: { outboundTtl: 123 } },
      db: { setEx: async (...args) => writes.push(args) },
      logdebug() {},
    }

    await invoke(recordOutboundTlsFailure, context, {}, { host: 'mx.example.test' })

    assert.equal(writes.length, 1)
    assert.equal(writes[0][0], 'tls-no-go:outbound:mx.example.test')
    assert.equal(writes[0][1], 123)
  })

  it('uses the inbound cache before STARTTLS is advertised and records failures', async () => {
    const connection = { remote: { ip: '192.0.2.10' }, notes: {} }
    const context = { db: { get: async () => 'cached-at' }, logdebug() {} }

    await invoke(checkInboundTlsCache, context, connection)
    assert.equal(connection.notes.tlsCacheSkip, 'cached-at')

    const writes = []
    const writeContext = {
      cfg: { main: { inboundTtl: 456 } },
      db: { setEx: async (...args) => writes.push(args) },
      logdebug() {},
    }
    connection.notes.tlsCacheFailure = { host: '192.0.2.10', at: 'failed-at' }

    await invoke(recordInboundTlsFailure, writeContext, connection)
    assert.deepEqual(writes, [['tls-no-go:inbound:192.0.2.10', 456, 'failed-at']])
  })
})
