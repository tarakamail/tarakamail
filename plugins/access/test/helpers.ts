const moduleDir = fileURLToPath(new URL('.', import.meta.url))
import { fileURLToPath } from 'node:url'
import { describe, it, beforeEach } from 'vitest'

import { makePlugin } from '@tarakamail/test-fixtures'

import assert from 'node:assert/strict'

const phases = ['mail', 'rcpt']
const types = ['white', 'black']
const cases = types.flatMap((type) => phases.map((phase) => ({ type, phase })))

describe('in_list', () => {
  let plugin
  beforeEach(() => {
    plugin = makePlugin('../src/index', { register: false })
  })

  for (const { type, phase } of cases) {
    it(`${type}, ${phase}`, () => {
      plugin.list = {
        [type]: {
          [phase]: { 'matt@exam.ple': true, 'matt@example.com': true },
        },
      }
      assert.equal(plugin.inList(type, phase, 'matt@exam.ple'), true)
      assert.equal(plugin.inList(type, phase, 'matt@example.com'), true)
      assert.equal(plugin.inList(type, phase, 'matt@non-exist'), false)
    })
  }

  it('lowercases the address beforeAll lookup', () => {
    plugin.list = { white: { mail: { 'matt@exam.ple': true } } }
    assert.equal(plugin.inList('white', 'mail', 'MATT@exam.ple'), true)
  })

  it('returns false when phase is undefined', () => {
    plugin.list = { white: { mail: {} } }
    assert.equal(
      plugin.inList('white', 'bogus_phase', 'user@example.com'),
      false,
    )
  })

  it('returns false when address is empty', () => {
    plugin.list = { white: { mail: {} } }
    assert.equal(plugin.inList('white', 'mail', ''), false)
    assert.equal(plugin.inList('white', 'mail', undefined), false)
  })
})

describe('in_re_list', () => {
  let plugin
  beforeEach(() => {
    plugin = makePlugin('access', { register: false })
  })

  for (const { type, phase } of cases) {
    it(`${type}, ${phase}`, () => {
      plugin.listRe = {
        [type]: { [phase]: [/^(.*exam.ple)$/i, /^(.*example.com)$/i] },
      }
      assert.equal(plugin.inReList(type, phase, 'matt@exam.ple'), true)
      assert.equal(plugin.inReList(type, phase, 'matt@example.com'), true)
      assert.equal(plugin.inReList(type, phase, 'matt@non-exist'), false)
    })
  }

  it('logs the matching regex pattern when list has entries', () => {
    // Regression: in_re_list was reading .source off the filename string
    // (cfg.re[type][phase]) instead of the compiled RegExp (list_re[type][phase]),
    // so the "empty file" debug fired on every check and a per-match debug
    // line was never produced.
    const logs = []
    plugin.listRe = {
      white: { mail: [new RegExp('^(.*@example\\.com)$', 'i')] },
    }
    plugin.logdebug = (msg) => logs.push(msg)

    plugin.inReList('white', 'mail', 'user@example.com')

    const joined = logs.join(' | ')
    assert.ok(
      logs.some((m) => m.startsWith('matched ') && m.includes('@example')),
      `expected a "matched" log line, got: ${joined}`,
    )
    assert.ok(
      !logs.some((m) => m.startsWith('empty file:')),
      `did not expect an "empty file" log line, got: ${joined}`,
    )
  })
})

describe('load_file', () => {
  let plugin
  beforeEach(() => {
    plugin = makePlugin('access', { configDir: moduleDir })
  })

  it('case normalizing', () => {
    plugin.loadFile('white', 'rcpt')
    assert.equal(plugin.inList('white', 'rcpt', 'admin2@example.com'), true)
    assert.equal(plugin.inList('white', 'rcpt', 'admin2@example.com'), true) // was ADMIN2@EXAMPLE.com
    assert.equal(plugin.inList('white', 'rcpt', 'admin1@example.com'), true) // was admin3@EXAMPLE.com
  })
})

describe('load_re_file', () => {
  let plugin
  beforeEach(() => {
    plugin = makePlugin('access', { configDir: moduleDir })
  })

  it('whitelist', () => {
    plugin.loadReFile('white', 'mail')
    assert.ok(plugin.listRe)
    assert.equal(
      plugin.inReList('white', 'mail', 'list@harakamail.com'),
      true,
    )
    assert.equal(plugin.inReList('white', 'mail', 'list@harail.com'), false)
    assert.equal(plugin.inReList('white', 'mail', 'LIST@harail.com'), false)
  })
})
