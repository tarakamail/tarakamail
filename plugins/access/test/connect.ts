import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const moduleDir = fileURLToPath(new URL('.', import.meta.url))
import { fileURLToPath } from 'node:url'
import { describe, it, beforeEach } from 'vitest'

import assert from 'node:assert/strict'

import {
  assertResult,
  callConnect,
  makeConnection,
  makePlugin,
} from '@tarakamail/test-fixtures'

describe('rdns_access', () => {
  let plugin, connection
  beforeEach(() => {
    plugin = makePlugin('access', { configDir: moduleDir })
    connection = makeConnection({ ip: '1.1.1.1', withTxn: true })
    connection.remote.host = 'host.example.com'
  })

  const denyMsg = 'host.example.com [1.1.1.1] You are not allowed to connect'

  const cases = [
    {
      name: 'no list',
      setup: () => {},
      expect: { rc: undefined, bucket: 'msg' },
    },
    {
      name: 'whitelist',
      setup: (p) => {
        p.list.white.conn['host.example.com'] = true
      },
      expect: { rc: undefined, bucket: 'pass' },
    },
    {
      name: 'blacklist',
      setup: (p) => {
        p.list.black.conn['host.example.com'] = true
      },
      expect: { rc: DENYDISCONNECT, bucket: 'fail', msg: denyMsg },
    },
    {
      name: 'blacklist regex',
      setup: (p, c) => {
        c.remote.host = 'host.antispam.com'
        p.listRe.black.conn = [new RegExp('^(.*spam.com)$', 'i')]
      },
      expect: {
        rc: DENYDISCONNECT,
        bucket: 'fail',
        msg: 'host.antispam.com [1.1.1.1] You are not allowed to connect',
      },
    },
  ]

  for (const c of cases) {
    it(c.name, async () => {
      c.setup(plugin, connection)
      const { rc, msg } = await callConnect(plugin, connection)
      assert.equal(rc, c.expect.rc)
      if (c.expect.msg !== undefined) assert.equal(msg, c.expect.msg)
      assertResult(connection, 'access', c.expect.bucket)
    })
  }

  it('returns next() when check.conn is false', async () => {
    plugin.cfg.check.conn = false
    const { rc } = await callConnect(plugin, connection)
    assert.equal(rc, undefined)
  })
})
