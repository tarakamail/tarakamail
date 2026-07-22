import { beforeEach, describe, it } from 'vitest'

import { callHook, assertCont } from '@tarakamail/test-fixtures'

import { setup } from './helpers'
import assert from 'node:assert/strict'

describe('emit_log', () => {
  let plugin, connection

  beforeEach(async () => {
    ;({ plugin, connection } = await setup())
  })

  it('writes collated results via loginfo and continues', async () => {
    let logged = false
    connection.loginfo = () => {
      logged = true
    }
    connection.results.add(plugin, { pass: 'valid_hostname' })
    const r = await callHook(plugin, 'emit_log', connection, 'host.example.com')
    assertCont(r)
    assert.ok(logged)
  })
})
