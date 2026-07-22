import { beforeEach, describe, it } from 'vitest'

import { assertResult, callHook, assertCont } from '@tarakamail/test-fixtures'

import { setup } from './helpers'
import assert from 'node:assert/strict'

describe('should_skip', () => {
  let plugin, connection

  beforeEach(async () => {
    ;({ plugin, connection } = await setup())
  })

  it('returns true (and short-circuits) when relaying and skip.relaying=true', () => {
    plugin.cfg.skip.relaying = true
    connection.relaying = true
    assert.equal(plugin.shouldSkip(connection, 'bare_ip'), true)
    assertResult(connection, plugin, 'skip', 'bare_ip(relay)')
  })

  it('returns true when remote is private and skip.private_ip=true', () => {
    plugin.cfg.skip.privateIp = true
    connection.remote.isPrivate = true
    assert.equal(plugin.shouldSkip(connection, 'bare_ip'), true)
    assertResult(connection, plugin, 'skip', 'bare_ip(private)')
  })

  it('returns true on a repeat invocation for the same hello.host', async () => {
    // first call records the helo_host and the _skip_hooks marker
    await callHook(plugin, 'init', connection, 'a.example.com')
    connection.hello.host = 'a.example.com'
    assert.equal(plugin.shouldSkip(connection, 'bare_ip'), false)
    // mark hello.host so the second call recognizes "already invoked"
    assert.equal(plugin.shouldSkip(connection, 'bare_ip'), true)
  })

  it('integration: bare_ip skips when relaying', async () => {
    plugin.cfg.check.bareIp = true
    plugin.cfg.skip.relaying = true
    connection.relaying = true
    const r = await callHook(plugin, 'bare_ip', connection, '192.0.2.1')
    assertCont(r)
    assertResult(connection, plugin, 'skip', 'bare_ip(relay)')
  })
})
