import { createRequire as __createRequire } from 'node:module'
import { fileURLToPath as __fileURLToPath } from 'node:url'
import { dirname as __pathDirname } from 'node:path'
import * as __cjsImport0 from '../src/lib/plugin'

const __nativeRequire = __createRequire(import.meta.url)
const require = (specifier) => {
  switch (specifier) {
    case '../src/lib/plugin': return __cjsImport0.default ?? __cjsImport0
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
const assert = require('node:assert/strict')
const path = require('node:path')
const { describe, it, beforeEach } = require('node:test')

const Plugin = require('../src/lib/plugin')

describe('plugin', () => {
  it('exports a Plugin function', () => {
    assert.equal(typeof Plugin, 'function')
  })

  it('creates a new Plugin from .js', () => {
    const newPlugin = new Plugin(path.join('test', 'fixtures', 'mock-plugin'))
    assert.ok(newPlugin)
  })

  it('creates a new Plugin from dir', () => {
    const newPlugin = new Plugin(path.join('test', 'fixtures', 'mock-plugin-dir'))
    assert.ok(newPlugin)
  })

  describe('register', () => {
    let plugin

    beforeEach(() => {
      plugin = new Plugin(path.join('test', 'fixtures', 'mock-plugin-dir'))
    })

    it('register exists', () => {
      assert.equal(typeof plugin.register, 'function')
    })

    it('register runs', () => {
      plugin.register()
      assert.ok(true) // register() didn't throw
    })

    it('can register plugin with inheritance', () => {
      const pi = new Plugin(path.join('test', 'fixtures', 'mock-plugin'))
      assert.equal(typeof pi.register, 'function')
      pi.register()
      assert.ok(Object.keys(pi.base))
    })

    it('plugin name remains the same after a plugin inherits', () => {
      const pi = new Plugin(path.join('test', 'fixtures', 'mock-plugin'))
      assert.equal(typeof pi.register, 'function')
      pi.register()
      assert.equal(pi.name, path.join('test', 'fixtures', 'mock-plugin'))
    })
  })

  describe('_get_plugin_path', () => {
    let plugin

    beforeEach(() => {
      plugin = new Plugin(path.join('test', 'fixtures', 'mock-plugin'))
    })

    it('returns a path for a .js plugin', () => {
      const result = plugin._get_plugin_path(path.join('test', 'fixtures', 'mock-plugin'))
      assert.ok(result)
      assert.ok(result.endsWith('.js'))
    })

    it('returns an absolute path', () => {
      const result = plugin._get_plugin_path(path.join('test', 'fixtures', 'mock-plugin'))
      assert.ok(path.isAbsolute(result))
    })

    it('returns a path ending in package.json for a dir plugin', () => {
      const result = plugin._get_plugin_path(path.join('test', 'fixtures', 'mock-plugin-dir'))
      assert.ok(result)
      assert.ok(result.endsWith('package.json'))
    })

    it('sets hasPackageJson true for a dir plugin', () => {
      plugin._get_plugin_path(path.join('test', 'fixtures', 'mock-plugin-dir'))
      assert.equal(plugin.hasPackageJson, true)
    })

    it('sets hasPackageJson false for a .js plugin', () => {
      plugin.hasPackageJson = true
      plugin._get_plugin_path(path.join('test', 'fixtures', 'mock-plugin'))
      assert.equal(plugin.hasPackageJson, false)
    })

    it('returns undefined for a non-existent plugin', () => {
      const result = plugin._get_plugin_path('nonexistent-plugin')
      assert.equal(result, undefined)
    })
  })

  describe('_get_code', () => {
    it('loads package plugins via directory require shim', () => {
      const pi = new Plugin(path.join('test', 'fixtures', 'mock-plugin-dir'))
      const code = pi._get_code(pi.plugin_path)

      assert.equal(typeof code, 'string')
      assert.ok(code.includes('require("'))
      assert.ok(code.includes('mock-plugin-dir'))
    })
  })
})


const __cjsDefault = module.exports
export default __cjsDefault
