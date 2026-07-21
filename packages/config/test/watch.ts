import { afterEach, beforeEach, describe, it } from "vitest"
import * as assert from "node:assert"
import fs from "node:fs"
import * as path from "node:path"
import { fileURLToPath } from "node:url"
import { createWatchRegistry } from "../src/lib/watch"

const testState = {}
const testConfigDir = fileURLToPath(new URL('./config', import.meta.url))

function loadWatch() {
  testState.watch?.closeAll()
  testState.watch = createWatchRegistry({ fs: testState.fs, scheduler: testState.scheduler })
  return testState.watch
}

describe('watch', function () {
  let consoleError
  let consoleLog

  beforeEach(function () {
    testState.fs = { ...fs }
    testState.scheduler = {
      setTimeout: (...args) => setTimeout(...args),
      clearTimeout: (timer) => clearTimeout(timer),
      setInterval: (...args) => setInterval(...args),
      clearInterval: (timer) => clearInterval(timer),
    }
    consoleError = console.error
    consoleLog = console.log
  })

  afterEach(function () {
    testState.watch?.closeAll()
    console.error = consoleError
    console.log = consoleLog
  })

  it('file skips no_watch and avoids duplicate watchers', function () {
    const Watch = loadWatch()
    let watchCalls = 0

    testState.fs.watch = () => {
      watchCalls++
      return { close() {}, unref() {} }
    }

    Watch.file({}, 'test/config/test.ini', 'ini', null, { no_watch: true })
    Watch.file({}, 'test/config/test.ini', 'ini')
    Watch.file({}, 'test/config/test.ini', 'ini')

    assert.equal(watchCalls, 1)
  })

  it('file handles ENOENT and recovers via stat timer', function () {
    const Watch = loadWatch()
    const name = path.join('test', 'config', 'missing-watch.ini')
    const reader = {
      _read_args: {
        [name]: { type: 'ini', options: { booleans: ['main.test'] }, cb() {} },
      },
      load_config_calls: 0,
      load_config() {
        this.load_config_calls++
      },
      last_load_error() {
        return undefined
      },
    }

    let watchCalls = 0
    let timerFn
    let intervalUnrefCalls = 0

    testState.fs.watch = () => {
      watchCalls++
      if (watchCalls === 1) {
        const err = new Error('missing')
        err.code = 'ENOENT'
        throw err
      }
      return { close() {}, unref() {} }
    }

    testState.fs.stat = (file, cb) => {
      assert.equal(file, name)
      cb(null, {})
    }

    testState.scheduler.setInterval = (fn) => {
      timerFn = fn
      return {
        unref() {
          intervalUnrefCalls++
        },
      }
    }

    Watch.file(reader, name, 'ini', reader._read_args[name].cb, {
      booleans: ['main.test'],
    })
    Watch.file(reader, `${name}.again`, 'ini', null, null)

    assert.equal(typeof timerFn, 'function')
    assert.equal(intervalUnrefCalls, 1)

    timerFn()

    assert.equal(reader.load_config_calls, 1)
    assert.equal(watchCalls, 3)
  })

  it('file logs non-ENOENT watch errors', function () {
    const Watch = loadWatch()
    const errors = []

    testState.fs.watch = () => {
      const err = new Error('denied')
      err.code = 'EACCES'
      throw err
    }
    console.error = (msg) => errors.push(msg)

    Watch.file({}, 'test/config/test.ini', 'ini')

    assert.equal(errors.length, 1)
    assert.match(errors[0], /Error watching config file:/)
  })

  it('onEvent reloads and re-watches on rename', function () {
    const Watch = loadWatch()
    const name = path.join('test', 'config', 'test.ini')
    const reader = {
      load_config_calls: 0,
      load_config() {
        this.load_config_calls++
      },
      last_load_error() {
        return undefined
      },
    }
    const args = {
      type: 'ini',
      options: {},
      cb_calls: 0,
      cb() {
        this.cb_calls++
      },
    }

    const watcher = {
      closed: 0,
      close() {
        this.closed++
      },
      unref() {},
    }
    let watchCalls = 0
    let watchListener

    testState.fs.watch = (file, opts, listener) => {
      watchCalls++
      watchListener = listener
      return watcher
    }

    testState.scheduler.setTimeout = (fn) => {
      fn()
      return 1
    }
    testState.scheduler.clearTimeout = () => {}
    console.log = () => {}

    Watch.file(reader, name, 'ini', args.cb.bind(args), args.options)
    watchListener('rename')

    assert.equal(reader.load_config_calls, 1)
    assert.equal(args.cb_calls, 1)
    assert.equal(watcher.closed, 1)
    assert.equal(watchCalls, 2)
  })

  it('dir watches a caller-supplied path (not just reader.config_path)', function () {
    const Watch = loadWatch()
    const cfgPath = testConfigDir
    const otherDir = path.join(testConfigDir, 'dir')
    const filename = 'test.ini'
    const fullPathInOther = path.join(otherDir, filename)

    const reader = {
      config_path: cfgPath,
      _read_args: {
        [fullPathInOther]: {
          type: 'ini',
          options: {},
          cb_calls: 0,
          cb() {
            this.cb_calls++
          },
        },
      },
      load_config_calls: 0,
      load_config() {
        this.load_config_calls++
      },
      last_load_error() {
        return undefined
      },
    }

    let watchTarget
    let watchListener
    testState.fs.watch = (target, opts, listener) => {
      watchTarget = target
      watchListener = listener
      return { close() {}, unref() {} }
    }

    testState.scheduler.setTimeout = (fn) => {
      fn()
      return 1
    }
    testState.scheduler.clearTimeout = () => {}
    console.log = () => {}

    Watch.dir(reader, otherDir)
    assert.equal(watchTarget, otherDir, 'fs.watch must be called on the caller-supplied dir')

    watchListener('change', filename)
    assert.equal(reader.load_config_calls, 1, 'change in other dir triggers reload')
    assert.equal(reader._read_args[fullPathInOther].cb_calls, 1)
  })

  it('dir skips getDir slots so it cannot load_config a directory (EISDIR)', function () {
    const Watch = loadWatch()
    const cfgPath = testConfigDir
    const subDir = 'tls'
    const subDirPath = path.join(cfgPath, subDir)

    const reader = {
      config_path: cfgPath,
      _read_args: {
        // getDir() registers the directory path itself as { opts }
        [subDirPath]: { opts: {} },
      },
      load_config_calls: 0,
      load_config() {
        this.load_config_calls++
      },
      last_load_error() {
        return undefined
      },
    }

    let watchListener
    testState.fs.watch = (target, opts, listener) => {
      watchListener = listener
      return { close() {}, unref() {} }
    }

    testState.scheduler.setTimeout = (fn) => {
      fn()
      return 1
    }
    testState.scheduler.clearTimeout = () => {}
    console.log = () => {}

    Watch.dir(reader, cfgPath)
    watchListener('change', subDir)

    assert.equal(reader.load_config_calls, 0, 'getDir directory slot must not be reloaded as a file')
  })

  it('dir handles ENOENT and recovers via stat timer', function () {
    const Watch = loadWatch()
    const dirPath = path.join(testConfigDir, 'missing-watch-dir')
    const reader = {
      config_path: testConfigDir,
      _read_args: {},
    }

    let watchCalls = 0
    const watchTargets = []
    let timerFn
    let intervalUnrefCalls = 0
    const errors = []

    testState.fs.watch = (target) => {
      watchCalls++
      watchTargets.push(target)
      if (watchCalls === 1) {
        const err = new Error('missing')
        err.code = 'ENOENT'
        throw err
      }
      return { close() {}, unref() {} }
    }

    testState.fs.stat = (target, cb) => {
      assert.equal(target, dirPath)
      cb(null, {})
    }

    testState.scheduler.setInterval = (fn) => {
      timerFn = fn
      return {
        unref() {
          intervalUnrefCalls++
        },
      }
    }

    console.error = (msg) => errors.push(msg)

    Watch.dir(reader, dirPath)

    assert.deepEqual(errors, [], 'ENOENT during dir watch must not log')
    assert.equal(typeof timerFn, 'function', 'a stat retry timer must be armed')
    assert.equal(intervalUnrefCalls, 1, 'timer must be unref()d')

    // simulate the directory appearing later
    timerFn()

    assert.equal(watchCalls, 2, 'watcher must reattach once the dir exists')
    assert.equal(watchTargets[1], dirPath)
  })

  it('dir logs non-ENOENT watch errors', function () {
    const Watch = loadWatch()
    const errors = []

    testState.fs.watch = () => {
      const err = new Error('denied')
      err.code = 'EACCES'
      throw err
    }
    console.error = (msg) => errors.push(msg)

    Watch.dir({ config_path: '/tmp/no-such-dir' })

    assert.equal(errors.length, 1)
    assert.match(errors[0], /Error watching directory/)
  })

  it('dir2 tolerates a stale watchCb (post-teardown race)', function () {
    const Watch = loadWatch()
    const dirPath = path.join(testConfigDir, 'dir2-stale')
    const reader = {
      _read_args: {
        [dirPath]: { opts: { watchCb: undefined } },
      },
    }

    let watchListener
    testState.fs.watch = (target, opts, listener) => {
      watchListener = listener
      return { close() {}, unref() {} }
    }

    testState.scheduler.setTimeout = (fn) => {
      assert.doesNotThrow(fn, 'sedation callback must not throw on stale watchCb')
      return { unref() {} }
    }
    testState.scheduler.clearTimeout = () => {}

    Watch.dir2(reader, dirPath)
    watchListener('change', 'host.pem')
  })

  it('close() shuts the watcher, clears pending sedation timers, and is idempotent', function () {
    const Watch = loadWatch()
    const dirPath = path.join(testConfigDir, 'close-me')
    const childFile = path.join(dirPath, 'a.ini')

    let closeCalls = 0
    let listener
    testState.fs.watch = (target, opts, l) => {
      listener = l
      return {
        close() {
          closeCalls++
        },
        unref() {},
      }
    }

    let pendingTimer = false
    let clearedTimers = 0
    testState.scheduler.setTimeout = () => {
      pendingTimer = true
      return { unref() {} }
    }
    testState.scheduler.clearTimeout = () => {
      if (pendingTimer) {
        clearedTimers++
        pendingTimer = false
      }
    }

    const reader = {
      _read_args: {
        [dirPath]: { opts: { watchCb() {} } },
        [childFile]: { type: 'ini', options: {}, cb() {} },
      },
    }

    Watch.dir2(reader, dirPath)
    // Trigger an event so a sedation timer gets queued under dirPath.
    listener('change', 'a.ini')
    assert.ok(pendingTimer, 'a sedation timer should be pending beforeAll close')

    Watch.close(reader, dirPath)

    assert.equal(closeCalls, 1, 'fs.watch().close() must be invoked exactly once')
    assert.equal(clearedTimers, 1, 'pending sedation timer under dirPath must be cleared')
    assert.equal(reader._read_args[dirPath], undefined, 'reader._read_args entry must be removed')

    // Second close must be a no-op (no fs.watch to close, no timers to clear).
    Watch.close(reader, dirPath)
    assert.equal(closeCalls, 1, 'second close() must not invoke close again')
  })

  it('dir and dir2 callbacks reload and invoke watchCb', function () {
    const Watch = loadWatch()
    const cfgPath = testConfigDir
    const dirPath = path.join(testConfigDir, 'dir')
    const filename = 'test.ini'
    const fullPath = path.join(cfgPath, filename)

    const reader = {
      config_path: cfgPath,
      _read_args: {
        [fullPath]: {
          type: 'ini',
          options: {},
          cb_calls: 0,
          cb() {
            this.cb_calls++
          },
        },
        [dirPath]: {
          opts: {
            watchCb_calls: 0,
            watchCb() {
              this.watchCb_calls++
            },
          },
        },
      },
      load_config_calls: 0,
      load_config() {
        this.load_config_calls++
      },
      last_load_error() {
        return undefined
      },
    }

    const watchCalls = []
    const watchers = []

    testState.fs.watch = (target, opts, listener) => {
      watchCalls.push({ target, opts, listener })
      const w = {
        unref_calls: 0,
        close() {},
        unref() {
          this.unref_calls++
        },
      }
      watchers.push(w)
      return w
    }

    testState.scheduler.setTimeout = (fn) => {
      fn()
      return 1
    }
    testState.scheduler.clearTimeout = () => {}
    console.log = () => {}

    Watch.dir(reader)
    watchCalls[0].listener('change')
    watchCalls[0].listener('change', 'nope.ini')
    watchCalls[0].listener('change', filename)

    Watch.dir2(reader, dirPath)
    watchCalls[1].listener('change', '1.ext')

    assert.equal(reader.load_config_calls, 1)
    assert.equal(reader._read_args[fullPath].cb_calls, 1)
    assert.equal(reader._read_args[dirPath].opts.watchCb_calls, 1)
    assert.equal(watchCalls[1].opts.persistent, false)
    assert.equal(watchCalls[1].opts.recursive, /win|darwin/.test(process.platform))
    assert.equal(watchers[1].unref_calls, 1)
  })
})
