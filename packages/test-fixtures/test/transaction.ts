import { describe, it, beforeEach } from "vitest"
import * as assert from "node:assert/strict"
import transaction from "../src/lib/transaction"
const api = {}


describe('transaction', () => {
  it('api createTransaction', () => {
    assert.equal(typeof transaction.createTransaction, 'function')
  })

  it('creates a new transaction', () => {
    const newTrans = transaction.createTransaction()
    assert.ok(newTrans)
  })

  it('can set and get a header', () => {
    const newTrans = transaction.createTransaction()
    newTrans.addHeader('X-Test-Header', 'Has a value')
    assert.equal(newTrans.header.get('X-Test-Header'), 'Has a value')
  })

  it('can call message_stream.add_line', () => {
    const newTrans = transaction.createTransaction()
    newTrans.messageStream.addLine('foo\r\n')
  })

  it('can add a multiple value header', () => {
    const newTrans = transaction.createTransaction()
    newTrans.addHeader('X-Test-Header', 'Has a value')
    newTrans.addHeader('X-Test-Header', 'and another')
    const testHdrVals = newTrans.header.getAll('X-Test-Header')
    assert.equal(testHdrVals[0], 'Has a value')
    assert.equal(testHdrVals[1], 'and another')
  })

  it('can add_data with parse_body = true', () => {
    const newTrans = transaction.createTransaction('', {
      headers: { maxLines: 1000 },
    })
    newTrans.parseBody = true
    newTrans.addData(`From: test@example.com\r\n`)
    newTrans.addData(`\r\n`)
    newTrans.addData(`abcde\r\n`)
    newTrans.addData(`zyxwvu\r\n`)
  })

  describe('Header', () => {
    let txn

    beforeEach(() => {
      txn = transaction.createTransaction()
    })

    it('add/get', () => {
      txn.header.add('From', 'Some Body <body@example.com>')
      assert.ok(txn)
      assert.equal(txn.header.get('From'), 'Some Body <body@example.com>')
    })

    it('get_decoded', () => {
      txn.header.add('From', 'Some Body <body@example.com>')
      assert.ok(txn)
      assert.equal(txn.header.getDecoded('From'), 'Some Body <body@example.com>')
    })
  })
})
