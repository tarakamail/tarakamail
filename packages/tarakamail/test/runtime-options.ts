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
      { HARAKA: './installation', harakaQueueDir: '../queues/a' },
      '/srv/work',
    )
    assert.equal(options.installRoot, '/srv/work/installation')
    assert.equal(options.queueDir, '/srv/queues/a')
  })

  it('maps switches without reading or modifying process.env', () => {
    const env = {
      harakaTestDir: '/tmp/test-installation',
      withoutConfigCache: '1',
      harakaJsConfig: 'true',
      nodeEnv: 'test',
      maxHeaderSize: '65536',
      yesReallyDoDiscard: 'yes',
      harakaLogsSuppress: 'true',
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
    const options = runtimeOptionsFromEnvironment({ maxHeaderSize: 'invalid' }, '/srv/app')
    assert.equal(options.maxHeaderSize, undefined)
  })
})
