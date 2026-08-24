import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { test } from 'vitest'
import { builtinPlugins } from '../src/registry'

const pluginMap = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../../plugins/plugin-map.json', import.meta.url)), 'utf8'),
)

test('registry contains every migrated plugin', () => {
  assert.equal(Object.keys(builtinPlugins).length, Object.keys(pluginMap).length)
  assert.deepEqual(Object.keys(builtinPlugins).sort(), Object.keys(pluginMap).sort())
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
