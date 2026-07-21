import { createRequire as __createRequire } from 'node:module'
import { fileURLToPath as __fileURLToPath } from 'node:url'
import { dirname as __pathDirname } from 'node:path'
import * as __cjsImport0 from '../src/index'

const __nativeRequire = __createRequire(import.meta.url)
const require = (specifier) => {
  switch (specifier) {
    case '../src/index': return __cjsImport0.default ?? __cjsImport0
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
const assert = require('assert')
const { describe, it } = require('node:test')
const fs = require('fs')
const path = require('path')

const ChunkEmitter = require('../src/index').ChunkEmitter

describe('chunk-emitter', function () {
  it('emits all unbuffered bytes', async () => {
    const msgPath = path.join(__dirname, 'fixtures', 'haraka-icon-attach.eml')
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
      __dirname,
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


const __cjsDefault = module.exports
export default __cjsDefault
