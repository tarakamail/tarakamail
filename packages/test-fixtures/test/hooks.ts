import { describe, it, beforeEach } from "vitest"
import { makePlugin, makeConnection, callConnect, callHelo, callMail, callRcpt, callDataPost, callQueue } from "../src/index"
import { resolveMethod, toAddress } from "../src/lib/hooks"
import * as assert from "node:assert/strict"
import * as path from "node:path"
import constants from "@tarakamail/core/constants"

const testState = {}

const fixturePath = path.join('test', 'fixtures', 'hook-plugin')

describe('typed hook helpers', () => {
  let plugin, conn
  beforeEach(() => {
    plugin = makePlugin(fixturePath)
    conn = makeConnection()
  })

  it('callConnect resolves via registered method', async () => {
    const r = await callConnect(plugin, conn)
    assert.equal(r.rc, undefined)
  })

  it('callHelo passes the helo host string through', async () => {
    const r = await callHelo(plugin, conn, 'mail.example.com')
    assert.equal(r.rc, undefined)
    assert.equal(conn.notes.lastHelo, 'mail.example.com')
  })

  it('callMail wraps the address into [Address, params]', async () => {
    const r = await callMail(plugin, conn, 'sender@example.com')
    assert.equal(r.rc, undefined)
    assert.equal(conn.notes.lastMailFrom, 'sender@example.com')
  })

  it('callRcpt wraps the address into [Address, params]', async () => {
    let captured
    plugin.hookRcptEcho = (next, c, params) => {
      captured = params
      next(constants.deny, 'no relay')
    }
    const r = await callRcpt(plugin, conn, 'rcpt@example.com')
    assert.equal(captured[0].address, 'rcpt@example.com')
    assert.deepEqual(captured[1], {})
    assert.equal(r.rc, constants.deny)
    assert.equal(r.msg, 'no relay')
  })

  it('callDataPost handles a 4.0-style async hook returning {rc, msg}', async () => {
    const r = await callDataPost(plugin, conn)
    assert.equal(r.rc, 902)
    assert.equal(r.msg, 'no thanks')
  })

  it('callQueue handles a 4.0-style async hook returning [rc, msg]', async () => {
    const r = await callQueue(plugin, conn)
    assert.equal(r.rc, 903)
    assert.equal(r.msg, 'try later')
  })

  it('callMail accepts a pre-built Address object', async () => {
    const addr = toAddress('user@example.com')
    const r = await callMail(plugin, conn, addr)
    assert.equal(conn.notes.lastMailFrom, 'user@example.com')
    assert.equal(r.rc, undefined)
  })

  it('callMail treats a string 4th arg as a method override (skipping params)', async () => {
    plugin.customMail = (next) => next(constants.deny, 'via override')
    const r = await callMail(plugin, conn, 'sender@example.com', 'custom_mail')
    assert.equal(r.rc, constants.deny)
    assert.equal(r.msg, 'via override')
  })

  it('respects register_hook(hook, method) with a non-hook_ method name', async () => {
    // The aliases plugin pattern: testState.register_hook('rcpt', 'aliases')
    plugin.aliases = (next, c, params) => {
      c.notes.handledBy = 'aliases'
      c.notes.rcptAddr = params?.[0]?.address
      next()
    }
    plugin.hooks.rcpt = ['aliases']
    const r = await callRcpt(plugin, conn, 'user@example.com')
    assert.equal(r.rc, undefined)
    assert.equal(conn.notes.handledBy, 'aliases')
    assert.equal(conn.notes.rcptAddr, 'user@example.com')
  })
})

describe('resolveMethod', () => {
  it('prefers the registered method from plugin.hooks', () => {
    const plugin = { name: 'p', hooks: { mail: ['custom_method'] }, customMethod: () => {} }
    assert.equal(resolveMethod(plugin, 'mail'), 'custom_method')
  })

  it('falls back to hook_<name>', () => {
    const plugin = { name: 'p', hooks: {}, hookMail: () => {} }
    assert.equal(resolveMethod(plugin, 'mail'), 'hookMail')
  })

  it('falls back to bare <name>', () => {
    const plugin = { name: 'p', hooks: {}, mail: () => {} }
    assert.equal(resolveMethod(plugin, 'mail'), 'mail')
  })

  it('respects an explicit override', () => {
    const plugin = { name: 'p', hooks: { mail: ['registered'] }, override: () => {}, registered: () => {} }
    assert.equal(resolveMethod(plugin, 'mail', 'override'), 'override')
  })

  it('throws when no method is found', () => {
    assert.throws(() => resolveMethod({ name: 'p', hooks: {} }, 'mail'), /no method/)
  })
})

describe('toAddress', () => {
  it('coerces a bare email string', () => {
    const a = toAddress('user@host')
    assert.equal(a.address, 'user@host')
  })

  it('passes through angle-bracketed strings', () => {
    const a = toAddress('<user@host>')
    assert.equal(a.address, 'user@host')
  })

  it('passes through Address instances unchanged', () => {
    const a = toAddress('user@host')
    assert.equal(toAddress(a), a)
  })

  it('coerces an {address} object', () => {
    const a = toAddress({ address: 'user@host' })
    assert.equal(a.address, 'user@host')
  })
})
