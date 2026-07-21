import { createRequire as __createRequire } from 'node:module'
import { fileURLToPath as __fileURLToPath } from 'node:url'
import { dirname as __pathDirname } from 'node:path'
import * as __cjsImport0 from '../src/index'
import * as __cjsImport1 from '../src/lib/get_public_ip'

const __nativeRequire = __createRequire(import.meta.url)
const require = (specifier) => {
  switch (specifier) {
    case '../src/index': return __cjsImport0.default ?? __cjsImport0
    case '../src/lib/get_public_ip': return __cjsImport1.default ?? __cjsImport1
    default: {
      const loaded = __nativeRequire(specifier)
      return loaded?.default ?? loaded
    }
  }
}
require.resolve = __nativeRequire.resolve
require.cache = __nativeRequire.cache
require.main = __nativeRequire.main
require.extensions = __nativeRequire.extensions
const module = { exports: {} }
const exports = module.exports
const __filename = __fileURLToPath(import.meta.url)
const __dirname = __pathDirname(__filename)
const assert = require('node:assert')
const path = require('node:path')
const { beforeEach, describe, it } = require('node:test')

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
  net_utils_mod = require('../src/lib/get_public_ip')
  net_utils_mod.config = net_utils_mod.config.module_config(path.resolve('test'))
})

describe('get_public_ip', () => {
  it('is accessible via main nu', () => {
    const nu = require('../src/index')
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


const __cjsDefault = module.exports
export default __cjsDefault
