import { afterEach, beforeEach, describe, it } from "vitest"
import * as assert from "node:assert"
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const testState = {}
const require = createRequire(import.meta.url)

const api = {}
const fixture = (name) => fileURLToPath(new URL(`../config/${name}`, import.meta.url))

beforeEach(function () {
  testState.ini = require('../../src/lib/readers/ini').default
  testState.opts = {
    booleans: ['main.bool_true', 'main.bool_false'],
  }
})

describe('ini', function () {
  it('requires', function () {
    assert.ok(testState.ini)
  })

  it('has a load function', function () {
    assert.ok(typeof testState.ini.load === 'function')
  })

  it('loads the test ini file', function () {
    const result = testState.ini.load(fixture('test.ini'), {})
    // console.log(result);
    assert.deepEqual(result.main, {
      bool_true: 'true',
      bool_false: 'false',
      str_true: 'true',
      str_false: 'false',
    })
  })

  describe('test.ini', function () {
    it('no opts', function () {
      const r = testState.ini.load(fixture('test.ini'), {})
      assert.strictEqual(r.main.bool_true, 'true')
      assert.strictEqual(r.main.bool_false, 'false')
      assert.strictEqual(r.main.str_true, 'true')
      assert.strictEqual(r.main.str_false, 'false')
    })

    it('opts', function () {
      const r = testState.ini.load(fixture('test.ini'), testState.opts).main
      assert.strictEqual(r.bool_true, true)
      assert.strictEqual(r.bool_false, false)
      assert.strictEqual(r.str_true, 'true')
      assert.strictEqual(r.str_false, 'false')
    })

    it('sect1, opts', function () {
      const r = testState.ini.load(fixture('test.ini'), {
        booleans: ['sect1.bool_true', 'sect1.bool_false'],
      })
      assert.strictEqual(r.sect1.bool_true, true)
      assert.strictEqual(r.sect1.bool_false, false)
      assert.strictEqual(r.sect1.str_true, 'true')
      assert.strictEqual(r.sect1.str_false, 'false')
    })

    it('sect1, opts, w/defaults', function () {
      const r = testState.ini.load(fixture('test.ini'), {
        booleans: ['+sect1.bool_true', '-sect1.bool_false', '+sect1.bool_true_default', 'sect1.-bool_false_default'],
      })
      assert.strictEqual(r.sect1.bool_true, true)
      assert.strictEqual(r.sect1.bool_false, false)
      assert.strictEqual(r.sect1.str_true, 'true')
      assert.strictEqual(r.sect1.str_false, 'false')
      assert.strictEqual(r.sect1.bool_true_default, true)
      assert.strictEqual(r.sect1.bool_false_default, false)
    })

    it('wildcard boolean', function () {
      const r = testState.ini.load(fixture('test.ini'), {
        booleans: ['+main.bool_true', '*.is_bool'],
      })
      assert.strictEqual(r['*'], undefined)
      assert.strictEqual(r.main.bool_true, true)
      assert.strictEqual(r.main.is_bool, undefined)
      assert.strictEqual(r['foo.com'].is_bool, true)
      assert.strictEqual(r['bar.com'].is_bool, false)
    })
  })

  describe('non-exist.ini (empty)', function () {
    it('is template', function () {
      assert.deepEqual(testState.ini.empty(), { main: {} })
    })

    it('boolean', function () {
      assert.deepEqual(testState.ini.empty({ booleans: ['reject'] }), {
        main: { reject: false },
      })
    })

    it('boolean true default', function () {
      assert.deepEqual(testState.ini.empty({ booleans: ['+reject'] }), {
        main: { reject: true },
      })
      assert.deepEqual(testState.ini.empty({ booleans: ['+main.reject'] }), {
        main: { reject: true },
      })
      assert.deepEqual(testState.ini.empty({ booleans: ['main.+reject'] }), {
        main: { reject: true },
      })
    })

    it('boolean false default', function () {
      assert.deepEqual(testState.ini.empty({ booleans: ['-reject'] }), {
        main: { reject: false },
      })
      assert.deepEqual(testState.ini.empty({ booleans: ['-main.reject'] }), {
        main: { reject: false },
      })
      assert.deepEqual(testState.ini.empty({ booleans: ['main.-reject'] }), {
        main: { reject: false },
      })
    })

    it('boolean false default, section', function () {
      assert.deepEqual(testState.ini.empty({ booleans: ['-reject.boolf'] }), {
        main: {},
        reject: { boolf: false },
      })
      assert.deepEqual(testState.ini.empty({ booleans: ['+reject.boolt'] }), {
        main: {},
        reject: { boolt: true },
      })
    })
  })

  describe('goobers.ini', function () {
    it('goobers.ini has invalid entry', function () {
      const result = testState.ini.load(fixture('goobers.ini'), {})
      assert.deepEqual(result, { main: {} })
    })
  })

  describe('prototype pollution', function () {
    beforeEach(function () {
      testState.warnings = []
      testState.origLogger = testState.ini.logger
      testState.ini.logger = (m) => testState.warnings.push(m)
    })
    afterEach(function () {
      testState.ini.logger = testState.origLogger
      delete Object.prototype.polluted
      delete Array.prototype.polluted
    })

    it('ignores a [__proto__] section', function () {
      const r = testState.ini.parseIni('x', {}, '[__proto__]\npolluted=yes\n')
      assert.strictEqual({}.polluted, undefined)
      assert.deepEqual(Object.keys(r), ['main'])
      assert.equal(testState.warnings.length, 1)
    })

    it('ignores [constructor] and [prototype] sections', function () {
      testState.ini.parseIni('x', {}, '[constructor]\nx=1\n[prototype]\ny=2\n')
      assert.strictEqual({}.x, undefined)
      assert.strictEqual({}.y, undefined)
      assert.equal(testState.warnings.length, 2)
    })

    it('ignores a __proto__ key', function () {
      const r = testState.ini.parseIni('x', {}, 'foo=bar\n__proto__=evil\n')
      assert.strictEqual({}.toString.name, 'toString') // sanity
      assert.strictEqual(r.main.foo, 'bar')
      assert.strictEqual(Object.prototype.polluted, undefined)
      assert.equal(testState.warnings.length, 1)
    })

    it('ignores a __proto__[] array key', function () {
      testState.ini.parseIni('x', {}, '__proto__[]=evil\n')
      assert.strictEqual([].polluted, undefined)
      assert.strictEqual(Array.prototype.polluted, undefined)
      assert.equal(testState.warnings.length, 1)
    })

    it('does not alias a section to an inherited member', function () {
      // [toString] previously aliased Object.prototype.toString
      const r = testState.ini.parseIni('x', {}, '[toString]\nx=1\n')
      assert.deepEqual(r.toString, { x: 1 })
      assert.strictEqual(typeof {}.toString, 'function')
    })
  })
})
