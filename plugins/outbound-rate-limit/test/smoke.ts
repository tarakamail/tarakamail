import assert from 'node:assert/strict'
import { test } from 'node:test'
import plugin from '../src/index'

test('outbound-rate-limit exports a plugin', () => {
  assert.equal(typeof plugin, 'object')
})
