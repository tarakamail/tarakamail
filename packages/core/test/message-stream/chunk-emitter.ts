import { describe, it } from "vitest"
import assert from "assert"
import fs from "fs"
import path from "path"
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const moduleDir = fileURLToPath(new URL('.', import.meta.url))

const api = {}

const ChunkEmitter = require('../../src/stream/index').ChunkEmitter

describe('chunk-emitter', function () {
  it('emits all unbuffered bytes', async () => {
    const msgPath = path.join(moduleDir, 'fixtures', 'haraka-icon-attach.eml')
    const eml = fs.readFileSync(msgPath, 'utf8')

    let written = 0

    const ce = new ChunkEmitter()

    const dataPromise = new Promise((resolve) => {
      ce.on('data', (chunk) => {
        written += chunk.length
        if (written === eml.length) {
          resolve(written)
        }
      })
    })

    ce.fill(eml)
    ce.end()

    const total = await dataPromise
    assert.equal(total, eml.length)
  })

  it('emits all bigger than buffer bytes', async () => {
    const msgPath = path.join(
      moduleDir,
      'fixtures',
      'haraka-tarball-attach.eml',
    )
    const eml = fs.readFileSync(msgPath, 'utf8')

    let written = 0

    const ce = new ChunkEmitter()

    const dataPromise = new Promise((resolve) => {
      ce.on('data', (chunk) => {
        written += chunk.length
        if (written === eml.length) {
          resolve(written)
        }
      })
    })

    ce.fill(eml)
    ce.end()

    const total = await dataPromise
    assert.equal(total, eml.length)
  })
})
