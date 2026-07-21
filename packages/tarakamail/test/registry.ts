import assert from 'node:assert/strict'
import test from 'node:test'
import { builtinPlugins } from '../src/registry'

test('registry contains all built-ins', () => {
  assert.equal(Object.keys(builtinPlugins).length, 30)
  assert.ok(builtinPlugins['auth/flat_file'])
  assert.ok(builtinPlugins['queue/smtp_forward'])
  assert.ok(builtinPlugins['rcpt_to.in_host_list'])
  assert.ok(builtinPlugins.redis)
})

test('every built-in registry entry resolves to an ESM plugin module', async () => {
  for (const [runtimeId, load] of Object.entries(builtinPlugins)) {
    const loaded = await load()
    assert.equal(typeof loaded.default, 'object', `${runtimeId} has a mutable default export object`)
    assert.ok(
      Object.keys(loaded).some((name) => name !== 'default'),
      `${runtimeId} exposes at least one named plugin export`,
    )
  }
})
