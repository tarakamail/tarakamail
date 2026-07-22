import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'
import { beforeEach, describe, it } from 'vitest'

import { callHook, assertCont, assertDeny, assertResult } from '@tarakamail/test-fixtures'

import { setup } from './helpers'

describe('host_mismatch', () => {
  let plugin, connection

  beforeEach(async () => {
    ;({ plugin, connection } = await setup())
    plugin.cfg.check.hostMismatch = true
  })

  it('skips when no previous helo recorded (1st)', async () => {
    const r = await callHook(plugin, 'host_mismatch', connection, 'a.example.com')
    assertCont(r)
    assertResult(connection, plugin, 'skip', 'host_mismatch(1st)')
  })

  it('passes when current helo matches previous', async () => {
    await callHook(plugin, 'init', connection, 'a.example.com')
    const r = await callHook(plugin, 'host_mismatch', connection, 'a.example.com')
    assertCont(r)
    assertResult(connection, plugin, 'pass', 'host_mismatch')
  })

  it('fails (no reject) when helo differs', async () => {
    await callHook(plugin, 'init', connection, 'helo.example.com')
    plugin.cfg.reject.hostMismatch = false
    const r = await callHook(plugin, 'host_mismatch', connection, 'anything')
    assertCont(r)
    assertResult(connection, plugin, 'fail')
  })

  it('DENYs when helo differs and reject=true', async () => {
    await callHook(plugin, 'init', connection, 'helo.example.com')
    plugin.cfg.reject.hostMismatch = true
    const r = await callHook(plugin, 'host_mismatch', connection, 'anything')
    assertDeny(r, /helo.example.com.*anything/i, DENY)
  })
})
