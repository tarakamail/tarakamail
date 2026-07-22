import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'
import { EventEmitter } from 'node:events'
import { beforeEach, describe, it } from 'vitest'
import { callHook, makeConnection, makePlugin } from '@tarakamail/test-fixtures'
import assert from 'node:assert/strict'

import childProcess from 'node:child_process'
import fs from 'node:fs'

const testState = {}


// npm modules

// start of tests
//    assert: https://nodejs.org/api/assert.html

beforeEach(function () {
  testState.plugin = makePlugin('esets', { register: false })
})

describe('esets', function () {
  it('loads', function () {
    assert.ok(testState.plugin)
  })
})

describe('load_esets_ini', function () {
  it('loads esets.ini from config/esets.ini', function () {
    testState.plugin.loadEsetsIni()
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

describe('interpret_esets_exit', function () {
  it('exit 0 (clean) -> CONT', function () {
    const r = testState.plugin.interpretEsetsExit(null, '', '')
    assert.equal(r.rc, undefined)
    assert.equal(r.exitCode, 0)
  })

  it('exit 2 (virus found) -> DENY with virus name', function () {
    const stdout = 'name="test.eml" result="infected" virus="Eicar-Test"\n'
    const err = Object.assign(new Error('exit 2'), { code: 2 })
    const r = testState.plugin.interpretEsetsExit(err, stdout, '')
    assert.equal(r.rc, DENY)
    assert.match(r.msg, /Eicar-Test/)
  })

  it('exit 2 with no virus= line falls back to UNKNOWN', function () {
    const err = Object.assign(new Error('exit 2'), { code: 2 })
    const r = testState.plugin.interpretEsetsExit(err, '', '')
    assert.equal(r.rc, DENY)
    assert.match(r.msg, /UNKNOWN/)
  })

  it('exit 1 (scanner internal error) -> DENYSOFT', function () {
    const err = Object.assign(new Error('exit 1'), { code: 1 })
    const r = testState.plugin.interpretEsetsExit(err, '', 'fatal\n')
    assert.equal(r.rc, DENYSOFT)
  })

  it('exit 4 (out-of-range) -> DENYSOFT', function () {
    const err = Object.assign(new Error('exit 4'), { code: 4 })
    const r = testState.plugin.interpretEsetsExit(err, '', 'wat\n')
    assert.equal(r.rc, DENYSOFT)
  })

  it('timeout / killed -> DENYSOFT (no numeric code)', function () {
    const err = Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })
    const r = testState.plugin.interpretEsetsExit(err, '', '')
    assert.equal(r.rc, DENYSOFT)
  })
})

describe('hook_data_post', function () {
  it('does not scan tmpfile afterAll a write error', async function () {
    testState.plugin.loadEsetsIni()

    let execFileCalled = 0
    const origExecFile = childProcess.execFile
    childProcess.execFile = () => {
      execFileCalled++
    }

    const fakeWs = new EventEmitter()
    const origCreateWriteStream = fs.createWriteStream
    fs.createWriteStream = () => fakeWs

    const conn = makeConnection({ withTxn: true })
    conn.transaction.messageStream = {
      pipe: () => {
        fakeWs.emit('error', new Error('ENOSPC'))
        fakeWs.emit('close')
      },
    }

    try {
      await callHook(testState.plugin, 'hook_data_post', conn)
    } finally {
      childProcess.execFile = origExecFile
      fs.createWriteStream = origCreateWriteStream
    }

    assert.equal(
      execFileCalled,
      0,
      'execFile must not be called afterAll a write error',
    )
  })
})
