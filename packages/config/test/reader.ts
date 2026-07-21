import { afterAll, afterEach, beforeEach, describe, it } from "vitest"
import * as assert from "node:assert"
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import { fileURLToPath } from 'node:url'
import { createReader } from '../src/lib/reader'
import { createRequire } from 'node:module'

const testState = {}
const require = createRequire(import.meta.url)
const moduleDir = fileURLToPath(new URL('.', import.meta.url))
const testConfigDir = path.join(moduleDir, 'config')
const testPath = (name) => path.join(testConfigDir, name)


// Windows: workers don't exit on .unref() alone.
afterAll(() => {
  testState.cfreader?.close()
})

describe('reader', function () {
  beforeEach(function () {
    testState.cfreader?.close()
    testState.jsContext = {}
    testState.cfreader = createReader({ configDir: testConfigDir, cache: false, watch: false })
    testState.opts = { booleans: ['main.bool_true', 'main.bool_false'] }
  })

  describe('load_config', function () {
    describe('non-exist.ini', function () {
      it('empty', function () {
        assert.deepEqual(testState.cfreader.load_config('non-exist.ini', 'ini'), {
          main: {},
        })
      })

      it('boolean', function () {
        assert.deepEqual(
          testState.cfreader.load_config('non-exist.ini', 'ini', {
            booleans: ['reject'],
          }),
          { main: { reject: false } },
        )
      })

      it('boolean true default', function () {
        assert.deepEqual(
          testState.cfreader.load_config('non-exist.ini', 'ini', {
            booleans: ['+reject'],
          }),
          { main: { reject: true } },
        )
        assert.deepEqual(
          testState.cfreader.load_config('non-exist.ini', 'ini', {
            booleans: ['+main.reject'],
          }),
          { main: { reject: true } },
        )
        assert.deepEqual(
          testState.cfreader.load_config('non-exist.ini', 'ini', {
            booleans: ['main.+reject'],
          }),
          { main: { reject: true } },
        )
      })

      it('boolean false default', function () {
        assert.deepEqual(
          testState.cfreader.load_config('non-exist.ini', 'ini', {
            booleans: ['-reject'],
          }),
          { main: { reject: false } },
        )
        assert.deepEqual(
          testState.cfreader.load_config('non-exist.ini', 'ini', {
            booleans: ['-main.reject'],
          }),
          { main: { reject: false } },
        )
        assert.deepEqual(
          testState.cfreader.load_config('non-exist.ini', 'ini', {
            booleans: ['main.-reject'],
          }),
          { main: { reject: false } },
        )
      })

      it('boolean false default, section', function () {
        assert.deepEqual(
          testState.cfreader.load_config('non-exist.ini', 'ini', {
            booleans: ['-reject.boolf'],
          }),
          { main: {}, reject: { boolf: false } },
        )
        assert.deepEqual(
          testState.cfreader.load_config('non-exist.ini', 'ini', {
            booleans: ['+reject.boolt'],
          }),
          { main: {}, reject: { boolt: true } },
        )
      })
    })

    describe('test.ini', function () {
      it('no opts', function () {
        const r = testState.cfreader.load_config(testPath('test.ini'), 'ini')
        assert.strictEqual(r.main.bool_true, 'true')
        assert.strictEqual(r.main.bool_false, 'false')
        assert.strictEqual(r.main.str_true, 'true')
        assert.strictEqual(r.main.str_false, 'false')
      })

      it('opts', function () {
        const r = testState.cfreader.load_config(testPath('test.ini'), 'ini', testState.opts)
        assert.strictEqual(r.main.bool_true, true)
        assert.strictEqual(r.main.bool_false, false)
        assert.strictEqual(r.main.str_true, 'true')
        assert.strictEqual(r.main.str_false, 'false')
      })

      it('sect1, opts', function () {
        const r = testState.cfreader.load_config(testPath('test.ini'), 'ini', {
          booleans: ['sect1.bool_true', 'sect1.bool_false'],
        })
        assert.strictEqual(r.sect1.bool_true, true)
        assert.strictEqual(r.sect1.bool_false, false)
        assert.strictEqual(r.sect1.str_true, 'true')
        assert.strictEqual(r.sect1.str_false, 'false')
      })

      it('sect1, opts, w/defaults', function () {
        const r = testState.cfreader.load_config(testPath('test.ini'), 'ini', {
          booleans: ['+sect1.bool_true', '-sect1.bool_false', '+sect1.bool_true_default', 'sect1.-bool_false_default'],
        })
        assert.strictEqual(r.sect1.bool_true, true)
        assert.strictEqual(r.sect1.bool_false, false)
        assert.strictEqual(r.sect1.str_true, 'true')
        assert.strictEqual(r.sect1.str_false, 'false')
        assert.strictEqual(r.sect1.bool_true_default, true)
        assert.strictEqual(r.sect1.bool_false_default, false)
      })

      it('funnychars, /', function () {
        const r = testState.cfreader.load_config(testPath('test.ini'))
        assert.strictEqual(r.funnychars['results.auth/auth_base.fail'], 'fun')
      })

      it('funnychars, _', function () {
        const r = testState.cfreader.load_config(testPath('test.ini'))
        assert.strictEqual(r.funnychars['results.auth/auth_base.fail'], 'fun')
      })

      it('ipv6 addr, :', function () {
        const r = testState.cfreader.load_config(testPath('test.ini'))
        assert.ok('2605:ae00:329::2' in r.has_ipv6)
      })

      it('empty value', function () {
        const r = testState.cfreader.load_config(testPath('test.ini'))
        assert.deepEqual({ first: undefined, second: undefined }, r.empty_values)
      })

      it('array', function () {
        const r = testState.cfreader.load_config(testPath('test.ini'))
        assert.deepEqual(['first_host', 'second_host', 'third_host'], r.array_test.hostlist)
        assert.deepEqual([123, 456, 789], r.array_test.intlist)
      })
    })
  })

  describe('read_dir', function () {
    it('returns dir contents', async function () {
      const dir = testPath('dir')
      assert.deepEqual(await testState.cfreader.read_dir(dir), [
        { data: 'contents1', path: path.join(dir, '1.ext') },
        { data: 'contents2', path: path.join(dir, '2.ext') },
        { data: 'contents3', path: path.join(dir, '3.ext') },
        { data: 'contents4', path: path.join(dir, 'subdir', '4.flat') },
      ])
    })

    it('returns dir with mixed types', async function () {
      const dir = testPath('mixed')
      assert.deepEqual(await testState.cfreader.read_dir(dir), [
        {
          data: { main: {}, sect: { one: 'true' } },
          path: path.join(dir, '1.ini'),
        },
        { data: { main: { two: false } }, path: path.join(dir, '2.yml') },
      ])
    })
  })

  describe('get_filetype_reader', function () {
    it('binary', function () {
      const reader = testState.cfreader.get_filetype_reader('binary')
      assert.equal(typeof reader.load, 'function')
      assert.equal(typeof reader.empty, 'function')
    })

    it('flat', function () {
      const reader = testState.cfreader.get_filetype_reader('flat')
      assert.equal(typeof reader.load, 'function')
      assert.equal(typeof reader.empty, 'function')
    })

    it('hjson', function () {
      const reader = testState.cfreader.get_filetype_reader('hjson')
      assert.equal(typeof reader.load, 'function')
      assert.equal(typeof reader.empty, 'function')
    })

    it('json', function () {
      const reader = testState.cfreader.get_filetype_reader('json')
      assert.equal(typeof reader.load, 'function')
      assert.equal(typeof reader.empty, 'function')
    })

    it('ini', function () {
      const reader = testState.cfreader.get_filetype_reader('ini')
      assert.equal(typeof reader.load, 'function')
      assert.equal(typeof reader.empty, 'function')
    })

    it('yaml', function () {
      const reader = testState.cfreader.get_filetype_reader('yaml')
      assert.equal(typeof reader.load, 'function')
      assert.equal(typeof reader.empty, 'function')
    })

    it('value', function () {
      const reader = testState.cfreader.get_filetype_reader('value')
      assert.equal(typeof reader.load, 'function')
      assert.equal(typeof reader.empty, 'function')
    })

    it('list', function () {
      const reader = testState.cfreader.get_filetype_reader('list')
      assert.equal(typeof reader.load, 'function')
      assert.equal(typeof reader.empty, 'function')
    })

    it('data', function () {
      const reader = testState.cfreader.get_filetype_reader('data')
      assert.equal(typeof reader.load, 'function')
      assert.equal(typeof reader.empty, 'function')
    })
  })

  describe('empty', function () {
    it('empty object for HJSON files', function () {
      const result = testState.cfreader.load_config(testPath('non-existent.hjson'))
      assert.deepEqual(result, {})
    })

    it('empty object for JSON files', function () {
      const result = testState.cfreader.load_config(testPath('non-existent.json'))
      assert.deepEqual(result, {})
    })

    it('empty object for YAML files', function () {
      const result = testState.cfreader.load_config(testPath('non-existent.yaml'))
      assert.deepEqual(result, {})
    })

    it('null for binary file', function () {
      const result = testState.cfreader.load_config(testPath('non-existent.bin'), 'binary')
      assert.equal(result, null)
    })

    it('null for flat file', function () {
      const result = testState.cfreader.load_config(testPath('non-existent.flat'))
      assert.deepEqual(result, null)
    })

    it('null for value file', function () {
      const result = testState.cfreader.load_config(testPath('non-existent.value'))
      assert.deepEqual(result, null)
    })

    it('empty array for list file', function () {
      const result = testState.cfreader.load_config(testPath('non-existent.list'))
      assert.deepEqual(result, [])
    })

    it('template ini for INI file', function () {
      const result = testState.cfreader.load_config(testPath('non-existent.ini'))
      assert.deepEqual(result, { main: {} })
    })
  })

  describe('get_cache_key', function () {
    it('no options is the name', function () {
      assert.equal(testState.cfreader.get_cache_key('test'), 'test')
    })

    it('one option is name + serialized opts', function () {
      assert.equal(testState.cfreader.get_cache_key('test', { foo: 'bar' }), 'test{"foo":"bar"}')
    })

    it('two options are returned predictably', function () {
      assert.equal(testState.cfreader.get_cache_key('test', { opt1: 'foo', opt2: 'bar' }), 'test{"opt1":"foo","opt2":"bar"}')
    })
  })

  describe('bad_config', function () {
    it('bad.yaml returns empty', function () {
      assert.deepEqual(testState.cfreader.load_config(testPath('bad.yaml')), {})
    })
  })

  describe('overrides', function () {
    it('missing hjson loads yaml instead', function () {
      assert.deepEqual(testState.cfreader.load_config(testPath('override2.hjson')), { hasDifferent: { value: false } })
    })

    it('missing json loads yaml instead', function () {
      assert.deepEqual(testState.cfreader.load_config(testPath('override.json')), {
        has: { value: true },
      })
    })
  })

  describe('js fallback', function () {
    beforeEach(function () {
      testState.cfreader.close()
      testState.cfreader = createReader({
        configDir: testConfigDir,
        cache: false,
        watch: false,
        allowJsFallback: true,
        jsContext: testState.jsContext,
      })
    })

    it('is disabled unless allowJsFallback is enabled', function () {
      testState.cfreader.close()
      testState.cfreader = createReader({ configDir: testConfigDir, cache: false, watch: false })
      // value-type empty is null; the point is it did NOT load the .js
      assert.strictEqual(testState.cfreader.load_config(testPath('js-fallback'), 'value'), null)
    })

    it('missing value file falls back to .js', function () {
      const result = testState.cfreader.load_config(testPath('js-fallback'), 'value')
      assert.equal(result, 'js-fallback-default')
    })

    it('re-reads explicit JS context on reload', function () {
      // Intentionally does NOT delete require.cache: this verifies the
      // js reader busts the cache itself, so .js configs hot-reload.
      assert.equal(testState.cfreader.load_config(testPath('js-fallback'), 'value'), 'js-fallback-default')
      testState.jsContext.fallback = 'from-context'
      assert.equal(testState.cfreader.load_config(testPath('js-fallback'), 'value'), 'from-context')
    })

    it('missing ini file falls back to .ini.js', function () {
      const result = testState.cfreader.load_config(testPath('js-fallback.ini'), 'ini')
      assert.deepEqual(result, { main: { host: 'js-ini-fallback-host' } })
    })

    it('.ini.js fallback re-reads explicit context on reload', function () {
      assert.deepEqual(testState.cfreader.load_config(testPath('js-fallback.ini'), 'ini'), {
        main: { host: 'js-ini-fallback-host' },
      })
      testState.jsContext.host = 'context-host'
      assert.deepEqual(testState.cfreader.load_config(testPath('js-fallback.ini'), 'ini'), {
        main: { host: 'context-host' },
      })
    })

    it('existing config file is not replaced by .js fallback', function () {
      // test.value exists; test.value.js does not — should load the plain file
      const result = testState.cfreader.load_config(testPath('test.value'), 'value')
      assert.ok(result !== null)
    })

    it('missing .js file returns empty (no infinite loop)', function () {
      const result = testState.cfreader.load_config(testPath('non-existent.js'), 'js')
      assert.deepEqual(result, {})
    })

    it('last_load_error is found for a broken fallback .js', function () {
      // create the throwing fixture outside test/ so the vitest runner
      // does not try to execute it as a test file
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hc-broken-'))
      const base = path.join(dir, 'broken')
      fs.writeFileSync(`${base}.js`, "throw new Error('intentional broken')\n")
      try {
        const result = testState.cfreader.load_config(base, 'value')
        // failed require -> empty, but the error must be discoverable
        // under the *original* (pre-fallback) name + type
        assert.deepEqual(result, {})
        const err = testState.cfreader.last_load_error(base, 'value')
        assert.ok(err instanceof Error)
        assert.match(err.message, /intentional broken/)
      } finally {
        fs.rmSync(dir, { recursive: true, force: true })
      }
    })

    it('successful fallback clears a prior load error', function () {
      testState.cfreader.load_config(testPath('js-fallback'), 'value')
      assert.equal(testState.cfreader.last_load_error(testPath('js-fallback'), 'value'), undefined)
    })
  })

  describe('get_path_to_config_dir', function () {
    it('uses an explicit config directory', function () {
      const explicit = createReader({ configDir: '/etc/config', watch: false })
      assert.equal('/etc/config', explicit.config_path)
      explicit.close()
    })

    it('uses the supplied test fixture directory', function () {
      assert.equal(testConfigDir, testState.cfreader.config_path)
    })

    it('default reader resolves from its package location', function () {
      const defaultReader = createReader({ watch: false })
      assert.ok(/packages\/config$/.test(defaultReader.config_path), defaultReader.config_path)
      defaultReader.close()
    })
  })
})
