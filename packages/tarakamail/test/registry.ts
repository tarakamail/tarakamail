import assert from 'node:assert/strict'
import { test } from 'vitest'
import { builtinPlugins } from '../src/registry'

test('registry contains every migrated plugin', () => {
  assert.equal(Object.keys(builtinPlugins).length, 79)
  assert.ok(builtinPlugins['auth/flat_file'])
  assert.ok(builtinPlugins['queue/smtp_forward'])
  assert.ok(builtinPlugins['rcpt_to.in_host_list'])
  assert.ok(builtinPlugins.redis)
  assert.ok(builtinPlugins.spf)
  assert.ok(builtinPlugins['helo.checks'])
  assert.ok(builtinPlugins.wildduck)
})

test('every registry entry resolves to an ESM plugin module', async () => {
  for (const [runtimeId, load] of Object.entries(builtinPlugins)) {
    const loaded = await load()
    assert.equal(typeof loaded.default, 'object', `${runtimeId} has a mutable default export object`)
    assert.ok(
      Object.keys(loaded).some((name) => name !== 'default'),
      `${runtimeId} exposes at least one named plugin export`,
    )
  }
})
