import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/constants'
import fixtures from '@tarakamail/test-fixtures'
import tlds from '@tarakamail/tld'


const { callHook, makeConnection, makePlugin } = fixtures

// haraka-tld loads its public suffix list asynchronously; without this
// get_organizational_domain() returns null and rdns_match/valid_hostname
// checks misfire. See https://github.com/haraka/haraka-tld.
async function setup(opts = {}) {
  await tlds.ready

  const plugin = makePlugin('helo.checks', { register: false })
  plugin.register()
  plugin.cfg = structuredClone(plugin.cfg)

  const connection = makeConnection({ ip: opts.ip ?? '208.75.199.19' })

  return { plugin, connection }
}

// Run every method registered on hookName ('helo' or 'ehlo') in order,
// stopping early on the first DENY*/OK code. Returns the final {rc, msg}.
async function runHookChain(plugin, hookName, connection, helo) {
  const denySet = new Set([DENY, DENYSOFT, DENYDISCONNECT, DENYSOFTDISCONNECT, OK])
  let last = { rc: undefined, msg: undefined }
  for (const method of plugin.hooks[hookName] ?? []) {
    last = await callHook(plugin, method, connection, helo)
    if (denySet.has(last.rc)) break
  }
  return last
}

export { runHookChain, setup }
