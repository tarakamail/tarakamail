import { createRequire as __createRequire } from 'node:module'
import { fileURLToPath as __fileURLToPath } from 'node:url'
import { dirname as __pathDirname } from 'node:path'
import * as __cjsImport0 from '../src/lib/comment-stripper'

const __nativeRequire = __createRequire(import.meta.url)
const require = (specifier) => {
  switch (specifier) {
    case '../src/lib/comment-stripper': return __cjsImport0.default ?? __cjsImport0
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
'use strict'

const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { describe, it } = require('node:test')
const { finished } = require('node:stream/promises')

const CommentStripper = require('../src/lib/comment-stripper')

const rawFile = path.resolve('test', 'fixtures', 'raw')
const outFile = path.resolve('test', 'fixtures', 'out')

describe('comment-stripper', () => {
  it('removes blank lines and comments', async () => {
    const rs = fs.createReadStream(rawFile)
    const ws = fs.createWriteStream(outFile)
    rs.pipe(new CommentStripper()).pipe(ws)
    await finished(ws)
  })

  it('handles buffer input requiring decoding', async () => {
    const stripper = new CommentStripper()
    let output = ''
    stripper.on('data', (chunk) => {
      output += chunk.toString()
    })

    // Write a buffer to trigger the decoding logic in _transform
    stripper.write(Buffer.from('line1\n//comment\n\nline2\n'))
    stripper.end()
    await finished(stripper)

    assert.equal(output, 'line1\nline2\n')
  })
})


const __cjsDefault = module.exports
export default __cjsDefault
