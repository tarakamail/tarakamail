import { beforeEach, describe, it } from 'vitest'

import { makeConnection, makePlugin } from '@tarakamail/test-fixtures'
import assert from 'node:assert/strict'

const testState = {}

beforeEach(function () {
  testState.plugin = makePlugin('avg', { register: false })
})

describe('avg', function () {
  it('loads', function () {
    assert.ok(testState.plugin)
  })
})

describe('load_avg_ini', function () {
  it('loads avg.ini from config/avg.ini', function () {
    testState.plugin.load_avg_ini()
    assert.ok(testState.plugin.cfg)
  })
})

describe('uses text fixtures', function () {
  it('sets up a connection', function () {
    testState.connection = makeConnection()
    assert.ok(testState.connection.server)
  })

  it('sets up a transaction', function () {
    testState.connection = makeConnection({ withTxn: true })
    assert.ok(testState.connection.transaction.header)
  })
})
