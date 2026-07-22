import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'
import { beforeEach, describe, it } from 'vitest'

import { callHook, assertCont, assertDeny, assertResult } from '@tarakamail/test-fixtures'

import { setup } from './helpers'

describe('match_re', () => {
  let plugin, connection

  beforeEach(async () => {
    ;({ plugin, connection } = await setup())
  })

  it('passes when helo does not match the list_re', async () => {
    plugin.cfg.listRe = /^(bad\.tld)$/i
    const r = await callHook(plugin, 'match_re', connection, 'not_in_re_list.net')
    assertCont(r)
    assertResult(connection, plugin, 'pass', 'match_re')
  })

  it('fails (no reject) on exact match', async () => {
    plugin.cfg.reject.matchRe = false
    plugin.cfg.listRe = /^(ylmf-pc)$/i
    const r = await callHook(plugin, 'match_re', connection, 'ylmf-pc')
    assertCont(r)
    assertResult(connection, plugin, 'fail', 'match_re')
  })

  it('DENYs on exact match when reject=true', async () => {
    plugin.cfg.reject.matchRe = true
    plugin.cfg.listRe = /^(ylmf-pc)$/i
    const r = await callHook(plugin, 'match_re', connection, 'ylmf-pc')
    assertDeny(r, /That HELO not allowed here/, DENY)
  })

  it('DENYs on pattern match when reject=true', async () => {
    plugin.cfg.reject.matchRe = true
    plugin.cfg.listRe = /^(ylm.*)$/i
    const r = await callHook(plugin, 'match_re', connection, 'ylmf-pc')
    assertDeny(r, /That HELO not allowed here/, DENY)
  })

  it('passes when no list_re is configured', async () => {
    plugin.cfg.listRe = undefined
    const r = await callHook(plugin, 'match_re', connection, 'whatever.example')
    assertCont(r)
    assertResult(connection, plugin, 'pass', 'match_re')
  })
})
