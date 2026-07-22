import { beforeEach, describe, it } from "vitest"
import * as assert from "node:assert"
import * as path from "node:path"
import nu from "../../src/net/index"
import getPublicIp from '../../src/net/get-public-ip'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
const require = createRequire(import.meta.url)
const moduleDir = fileURLToPath(new URL('.', import.meta.url))

const api = {}

function hasStun() {
  try {
    require('@msimerson/stun')
  } catch (ignore) {
    console.log('stun skipped')
    return false
  }
  return true
}

let netUtilsMod

beforeEach(() => {
  netUtilsMod = getPublicIp
  netUtilsMod.config = netUtilsMod.config.moduleConfig(moduleDir)
})

describe('get_public_ip', () => {
  it('is accessible via main nu', () => {
        assert.equal(typeof nu.getPublicIp, 'function')
  })

  it('cached', () =>
    new Promise((resolve) => {
      netUtilsMod.publicIp = '1.1.1.1'
      netUtilsMod.getPublicIp((err, ip) => {
        assert.equal(null, err)
        assert.equal('1.1.1.1', ip)
        resolve()
      })
    }))

  it('cached, async', async () => {
    netUtilsMod.publicIp = '1.1.1.1'
    const ip = await netUtilsMod.getPublicIp()
    assert.equal('1.1.1.1', ip)
  })

  it('normal', () =>
    new Promise((resolve) => {
      netUtilsMod.publicIp = undefined
      netUtilsMod.getPublicIp((err, ip) => {
        if (!hasStun()) return resolve()
        if (err) {
          console.error(err)
        } else {
          console.log(`stun success: ${ip}`)
          assert.equal(null, err)
          assert.ok(ip, ip)
        }
        resolve()
      })
    }))

  it('normal, async', async () => {
    netUtilsMod.publicIp = undefined

    if (!hasStun()) return

    try {
      const ip = await netUtilsMod.getPublicIp()
      console.log(`stun success: ${ip}`)
      assert.ok(ip, ip)
    } catch (e) {
      console.error(e)
    }
  })

  it('honors smtp.ini main.public_ip override (skips STUN)', async () => {
    netUtilsMod.publicIp = undefined
    const origConfig = netUtilsMod.config
    netUtilsMod.config = {
      get: () => ({ main: { publicIp: '203.0.113.42' } }),
    }
    try {
      const ip = await netUtilsMod.getPublicIp()
      assert.equal(ip, '203.0.113.42')
    } finally {
      netUtilsMod.config = origConfig
    }
  })
})
