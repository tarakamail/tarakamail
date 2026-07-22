import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const moduleDir = fileURLToPath(new URL('.', import.meta.url))
import { fileURLToPath } from 'node:url'
import { describe, it, beforeEach } from 'vitest'

import assert from 'node:assert/strict'

import {
  assertResult,
  callHook,
  callMail,
  makeConnection,
  makePlugin,
} from '@tarakamail/test-fixtures'

describe('mail_from_access', () => {
  let plugin, connection
  beforeEach(() => {
    plugin = makePlugin('access', { configDir: moduleDir })
    connection = makeConnection({ withTxn: true })
  })

  const cases = [
    {
      name: 'no lists populated',
      setup: () => {},
      addr: 'list@unknown.com',
      expect: { rc: undefined, bucket: 'msg' },
    },
    {
      name: 'whitelisted addr',
      setup: (p) => {
        p.list.white.mail['list@harakamail.com'] = true
      },
      addr: 'list@harakamail.com',
      expect: { rc: undefined, bucket: 'pass' },
    },
    {
      name: 'blacklisted addr',
      setup: (p) => {
        p.list.black.mail['list@badmail.com'] = true
      },
      addr: 'list@badmail.com',
      expect: { rc: DENY, bucket: 'fail' },
    },
    {
      name: 'blacklisted domain',
      setup: (p) => {
        p.listRe.black.mail = [/^(.*@spam.com)$/i]
      },
      addr: 'bad@spam.com',
      expect: { rc: DENY, bucket: 'fail' },
    },
    {
      name: 'blacklisted domain, white addr',
      setup: (p) => {
        p.list.white.mail['special@spam.com'] = true
        p.listRe.black.mail = [/^(.*@spam.com)$/i]
      },
      addr: 'special@spam.com',
      expect: { rc: undefined, bucket: 'pass' },
    },
    {
      name: 'skips null sender',
      setup: () => {},
      addr: '<>',
      expect: { rc: undefined, bucket: 'skip' },
    },
  ]

  for (const c of cases) {
    it(c.name, async () => {
      c.setup(plugin)
      const { rc } = await callMail(plugin, connection, c.addr)
      assert.equal(rc, c.expect.rc)
      assertResult(connection.transaction, 'access', c.expect.bucket)
    })
  }

  it('skips when params are missing', async () => {
    const { rc } = await callHook(plugin, 'mail_from_access', connection, [])
    assert.equal(rc, undefined)
    assertResult(connection.transaction, 'access', 'skip')
  })

  it('returns next() when check.mail is false', async () => {
    plugin.cfg.check.mail = false
    const { rc } = await callMail(plugin, connection, 'user@example.com')
    assert.equal(rc, undefined)
  })
})
