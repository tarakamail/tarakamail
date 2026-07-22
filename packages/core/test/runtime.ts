import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, it } from 'vitest'

import { createRuntime } from '../src/runtime'

const roots = []
const runtimes = []

async function createTestRuntime(name) {
  const installRoot = await fs.mkdtemp(path.join(os.tmpdir(), `tarakamail-runtime-${name}-`))
  const configDir = path.join(installRoot, 'config')
  const queueDir = path.join(installRoot, 'queue')
  await Promise.all([fs.mkdir(configDir), fs.mkdir(queueDir)])
  roots.push(installRoot)
  const runtime = createRuntime({
    installRoot,
    configDir,
    queueDir,
    pluginSearchRoots: [path.join(installRoot, 'plugins'), path.join(installRoot, 'node_modules')],
    serviceFactories: { redis: { url: `redis://127.0.0.1/${name}` } },
    config: { cache: false, watch: false },
  })
  runtimes.push(runtime)
  return runtime
}

afterEach(async () => {
  await Promise.all(runtimes.splice(0).map((runtime) => runtime.close()))
  await Promise.all(roots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true })))
})

describe('createRuntime', () => {
  it('keeps configuration, queues, TLS, plugins, services, and listeners isolated', async () => {
    const [a, b] = await Promise.all([createTestRuntime('a'), createTestRuntime('b')])

    a.tls.certsByHost.set('*.marker', 'a')
    b.tls.certsByHost.set('*.marker', 'b')
    a.plugins.registeredPlugins.onlyA = { name: 'onlyA' }
    b.plugins.registeredPlugins.onlyB = { name: 'onlyB' }

    const listeners = [net.createServer(), net.createServer()]
    a.server.listeners.push(listeners[0])
    b.server.listeners.push(listeners[1])
    await Promise.all(
      listeners.map(
        (listener) =>
          new Promise((resolve) => listener.listen(0, '127.0.0.1', resolve)),
      ),
    )

    assert.notEqual(a.config.rootPath, b.config.rootPath)
    assert.notEqual(a.outbound, b.outbound)
    assert.equal(a.outbound.getStats(), '0/0/0')
    assert.equal(a.tls.certsByHost['*'].marker, 'a')
    assert.equal(b.tls.certsByHost['*'].marker, 'b')
    assert.deepEqual(Object.keys(a.plugins.registeredPlugins), ['onlyA'])
    assert.deepEqual(Object.keys(b.plugins.registeredPlugins), ['onlyB'])
    assert.notEqual(a.services.redis.url, b.services.redis.url)
    assert.notEqual(listeners[0].address().port, listeners[1].address().port)

    await a.close()
    assert.equal(listeners[0].listening, false)
    assert.equal(listeners[1].listening, true)
  })

  it('rejects implicit relative runtime paths', () => {
    assert.throws(
      () => createRuntime({ installRoot: '.', configDir: '.', queueDir: '.', pluginSearchRoots: [], serviceFactories: {} }),
      /absolute installRoot/,
    )
  })
})
