import { cont as CONT, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, ok as OK } from '@tarakamail/core/constants'
import fixtures from '@tarakamail/test-fixtures'
import tlds from '@tarakamail/core/tld'

const { callHook, makeConnection, makePlugin } = fixtures

export async function setup(opts = {}) {
  await tlds.ready
  const plugin = makePlugin('helo.checks', { register: false })
  plugin.register()
  plugin.cfg = structuredClone(plugin.cfg)
  const connection = makeConnection({ ip: opts.ip ?? '208.75.199.19' })
  return { plugin, connection }
}

export async function runHookChain(plugin, hookName, connection, helo) {
  const denySet = new Set([DENY, DENYSOFT, DENYDISCONNECT, DENYSOFTDISCONNECT, OK])
  let last = { rc: undefined, msg: undefined }
  for (const method of plugin.hooks[hookName] ?? []) {
    last = await callHook(plugin, method, connection, helo)
    if (denySet.has(last.rc)) break
  }
  return last
}
