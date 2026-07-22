import { describe, it } from "vitest"
import * as assert from "node:assert/strict"
import * as path from "node:path"
import fixtures from "../src/index"
const api = {}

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

  it('line-socket', () => {
    assert.equal('function', typeof fixtures.lineSocket.connect)
  })

  it('plugin', () => {
    const p = new fixtures.plugin(path.join('test', 'fixtures', 'mock-plugin'))
    assert.equal('function', typeof p._compile)
  })

  it('result_store', () => {
    const rs = new fixtures.resultStore()
    // console.log(rs);
    assert.equal('function', typeof rs.add)
  })

  it('util-hmail-item', () => {
    assert.equal('function', typeof fixtures.utilHmailitem.newMockHMailItem)
  })
})
