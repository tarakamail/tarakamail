import assert from 'node:assert/strict'
import { test } from 'vitest'
import plugin from '../src/index'

test('wildduck exports a plugin', () => {
  assert.equal(typeof plugin, 'object')
})
