import assert from 'node:assert/strict'
import path from 'node:path'
import { describe, it } from 'vitest'

import { runtimeOptionsFromEnvironment } from '../src/runtime-options'

describe('runtimeOptionsFromEnvironment', () => {
  it('uses the invocation directory when no installation root is supplied', () => {
    const options = runtimeOptionsFromEnvironment({}, '/srv/tarakamail')
    assert.equal(options.installRoot, '/srv/tarakamail')
    assert.equal(options.configDir, '/srv/tarakamail/config')
    assert.equal(options.queueDir, '/srv/tarakamail/queue')
    assert.deepEqual(options.pluginSearchRoots, ['/srv/tarakamail/plugins', '/srv/tarakamail/node_modules'])
  })

  it('resolves environment paths relative to the supplied invocation directory', () => {
    const options = runtimeOptionsFromEnvironment(
      { HARAKA: './installation', HARAKA_QUEUE_DIR: '../queues/a' },
      '/srv/work',
    )
    assert.equal(options.installRoot, '/srv/work/installation')
    assert.equal(options.queueDir, '/srv/queues/a')
  })

  it('maps switches without reading or modifying process.env', () => {
    const env = {
      HARAKA_TEST_DIR: '/tmp/test-installation',
      WITHOUT_CONFIG_CACHE: '1',
      HARAKA_JS_CONFIG: 'true',
      NODE_ENV: 'test',
      MAX_HEADER_SIZE: '65536',
      YES_REALLY_DO_DISCARD: 'yes',
      HARAKA_LOGS_SUPPRESS: 'true',
    }
    const snapshot = structuredClone(env)
    const options = runtimeOptionsFromEnvironment(env, path.parse('/').root)
    assert.deepEqual(env, snapshot)
    assert.equal(options.installRoot, '/tmp/test-installation')
    assert.deepEqual(options.config, { cache: false, allowJsFallback: true })
    assert.equal(options.nodeEnv, 'test')
    assert.equal(options.maxHeaderSize, 65536)
    assert.equal(options.allowDiscard, true)
    assert.equal(options.suppressLogs, true)
  })

  it('ignores an invalid maximum header size', () => {
    const options = runtimeOptionsFromEnvironment({ MAX_HEADER_SIZE: 'invalid' }, '/srv/app')
    assert.equal(options.maxHeaderSize, undefined)
  })
})
