import { beforeEach, describe, it } from "vitest"
import * as assert from "node:assert"
import * as path from "node:path"
import nu from "../src/index"
import getPublicIp from '../src/lib/get_public_ip'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
const require = createRequire(import.meta.url)
const moduleDir = fileURLToPath(new URL('.', import.meta.url))

const api = {}

function has_stun() {
  try {
    require('@msimerson/stun')
  } catch (ignore) {
    console.log('stun skipped')
    return false
  }
  return true
}

let net_utils_mod

beforeEach(() => {
  net_utils_mod = getPublicIp
  net_utils_mod.config = net_utils_mod.config.module_config(moduleDir)
})

describe('get_public_ip', () => {
  it('is accessible via main nu', () => {
        assert.equal(typeof nu.get_public_ip, 'function')
  })

  it('cached', () =>
    new Promise((resolve) => {
      net_utils_mod.public_ip = '1.1.1.1'
      net_utils_mod.get_public_ip((err, ip) => {
        assert.equal(null, err)
        assert.equal('1.1.1.1', ip)
        resolve()
      })
    }))

  it('cached, async', async () => {
    net_utils_mod.public_ip = '1.1.1.1'
    const ip = await net_utils_mod.get_public_ip()
    assert.equal('1.1.1.1', ip)
  })

  it('normal', () =>
    new Promise((resolve) => {
      net_utils_mod.public_ip = undefined
      net_utils_mod.get_public_ip((err, ip) => {
        if (!has_stun()) return resolve()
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
    net_utils_mod.public_ip = undefined

    if (!has_stun()) return

    try {
      const ip = await net_utils_mod.get_public_ip()
      console.log(`stun success: ${ip}`)
      assert.ok(ip, ip)
    } catch (e) {
      console.error(e)
    }
  })

  it('honors smtp.ini main.public_ip override (skips STUN)', async () => {
    net_utils_mod.public_ip = undefined
    const origConfig = net_utils_mod.config
    net_utils_mod.config = {
      get: () => ({ main: { public_ip: '203.0.113.42' } }),
    }
    try {
      const ip = await net_utils_mod.get_public_ip()
      assert.equal(ip, '203.0.113.42')
    } finally {
      net_utils_mod.config = origConfig
    }
  })
})
