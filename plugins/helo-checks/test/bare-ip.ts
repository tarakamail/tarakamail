import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'
import { beforeEach, describe, it } from 'vitest'

import { callHook, assertCont, assertDeny, assertResult } from '@tarakamail/test-fixtures'

import { setup } from './helpers'

describe('bare_ip', () => {
  let plugin, connection

  beforeEach(async () => {
    ;({ plugin, connection } = await setup())
    plugin.cfg.check.bareIp = true
  })

  it('passes when helo is bracketed (address literal)', async () => {
    plugin.cfg.reject.bareIp = true
    const r = await callHook(plugin, 'bare_ip', connection, '[192.168.1.2]')
    assertCont(r)
    assertResult(connection, plugin, 'pass', 'bare_ip')
  })

  it('fails (no reject) when helo is a bare IPv4', async () => {
    plugin.cfg.reject.bareIp = false
    const r = await callHook(plugin, 'bare_ip', connection, '192.168.1.1')
    assertCont(r)
    assertResult(connection, plugin, 'fail', 'bare_ip(invalid literal)')
  })

  it('DENYs when helo is a bare IPv4 and reject=true', async () => {
    plugin.cfg.reject.bareIp = true
    const r = await callHook(plugin, 'bare_ip', connection, '192.168.1.1')
    assertDeny(r, /Invalid address format in HELO/, DENY)
  })

  it('fails when helo is a bare IPv6 (with IPv6: prefix)', async () => {
    plugin.cfg.reject.bareIp = false
    const r = await callHook(plugin, 'bare_ip', connection, 'IPv6:2001:db8::1')
    assertCont(r)
    assertResult(connection, plugin, 'fail', 'bare_ip(invalid literal)')
  })
})
