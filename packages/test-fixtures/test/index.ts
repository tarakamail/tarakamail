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
const assert = require('node:assert/strict')
const path = require('node:path')
const { describe, it } = require('node:test')

const fixtures = require('../src/index')

describe('test-fixtures', () => {
  it('stub', () => {
    assert.equal('function', typeof fixtures.stub.stub)
  })

  it('logger', () => {
    assert.equal('function', typeof fixtures.logger.loginfo)
  })

  it('connection', () => {
    assert.equal('function', typeof fixtures.connection.createConnection)
  })

  it('transaction', () => {
    assert.equal('function', typeof fixtures.transaction.createTransaction)
  })

  it('line_socket', () => {
    assert.equal('function', typeof fixtures.line_socket.connect)
  })

  it('plugin', () => {
    const p = new fixtures.plugin(path.join('test', 'fixtures', 'mock-plugin'))
    assert.equal('function', typeof p._compile)
  })

  it('result_store', () => {
    const rs = new fixtures.result_store()
    // console.log(rs);
    assert.equal('function', typeof rs.add)
  })

  it('util_hmailitem', () => {
    assert.equal('function', typeof fixtures.util_hmailitem.newMockHMailItem)
  })
})


const __cjsDefault = module.exports
export default __cjsDefault
