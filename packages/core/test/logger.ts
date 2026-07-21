import { createRequire as __createRequire } from 'node:module'
import { fileURLToPath as __fileURLToPath } from 'node:url'
import { dirname as __pathDirname } from 'node:path'
import * as __cjsImport0 from '../src/logger'

const __nativeRequire = __createRequire(import.meta.url)
const require = (specifier) => {
  switch (specifier) {
    case '../src/logger': return __cjsImport0.default ?? __cjsImport0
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
const state = {}
'use strict'

const { describe, it, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const util = require('node:util')

const _set_up = () => {
    state.logger = require('../src/logger')
}

describe('logger', () => {
    beforeEach(_set_up)

    describe('init', () => {
        it('logger', () => {
            assert.ok(state.logger)
        })
    })

    describe('log', () => {
        const formats = ['DEFAULT', 'LOGFMT', 'JSON']

        for (const fmt of formats) {
            it(`log in ${fmt} format`, () => {
                state.logger.deferred_logs = []
                state.logger.format = state.logger.formats[fmt]
                assert.ok(state.logger.log('WARN', 'test warning'))
                assert.equal(state.logger.deferred_logs.length, 1)
            })

            it(`log in ${fmt} format w/deferred`, () => {
                state.logger.format = state.logger.formats[fmt]
                state.logger.plugins = { plugin_list: true }
                state.logger.deferred_logs.push({ level: 'INFO', data: 'log test info' })
                assert.ok(state.logger.log('INFO', 'another test info'))
            })
        }
    })

    describe('level', () => {
        it('both INFO and LOGINFO are log levels', () => {
            assert.equal(state.logger.levels.INFO, 6)
            assert.equal(state.logger.levels.LOGINFO, 6)
        })
    })

    describe('set_format', () => {
        // [input, expected format key]
        const cases = [
            ['DEFAULT', 'DEFAULT'],
            ['LOGFMT', 'LOGFMT'],
            ['JSON', 'JSON'],
            ['', 'DEFAULT'], // empty → DEFAULT
            ['default', 'DEFAULT'], // case-insensitive → DEFAULT
            ['invalid', 'DEFAULT'], // unknown → DEFAULT
        ]
        for (const [input, expectedKey] of cases) {
            it(`set_format(${JSON.stringify(input)}) → ${expectedKey}`, () => {
                state.logger.format = ''
                state.logger.set_format(input)
                assert.equal(state.logger.format, state.logger.formats[expectedKey])
            })
        }
    })

    describe('set_loglevel', () => {
        // [input, expected level key or null for numeric assertion]
        const cases = [
            ['LOGINFO', 'LOGINFO'],
            ['INFO', 'INFO'],
            ['emerg', 'EMERG'], // case-insensitive
            [6, null], // numeric passthrough
            ['invalid', 'WARN'], // unknown → WARN
        ]
        for (const [input, expectedKey] of cases) {
            it(`set_loglevel(${JSON.stringify(input)}) → ${expectedKey ?? input}`, () => {
                state.logger.set_loglevel(input)
                const expected = expectedKey ? state.logger.levels[expectedKey] : input
                assert.equal(state.logger.loglevel, expected)
            })
        }
    })

    describe('set_timestamps', () => {
        it('set timestamps to false', () => {
            state.logger.timestamps = undefined
            state.logger.set_timestamps(false)
            assert.equal(state.logger.timestamps, false)
        })

        it('set timestamps to true', () => {
            state.logger.timestamps = undefined
            state.logger.set_timestamps(true)
            assert.equal(state.logger.timestamps, true)
        })
    })

    describe('would_log', () => {
        it('should', () => {
            state.logger.loglevel = 4
            assert.equal(false, state.logger.would_log(7))
            assert.equal(false, state.logger.would_log(6))
            assert.equal(false, state.logger.would_log(5))
        })

        it('should not', () => {
            state.logger.loglevel = 4
            assert.equal(true, state.logger.would_log(4))
            assert.equal(true, state.logger.would_log(3))
            assert.equal(true, state.logger.would_log(2))
            assert.equal(true, state.logger.would_log(1))
        })
    })

    describe('log_respond', () => {
        it('invalid retval', () => {
            assert.equal(false, state.logger.log_respond(901))
        })

        it('valid retval', () => {
            const data = { level: 'INFO', data: 'test data' }
            assert.equal(true, state.logger.log_respond(900, 'test msg', data))
        })
    })

    describe('dump_logs', () => {
        it('empty', () => {
            assert.ok(state.logger.dump_logs(0))
        })

        it('with deferred', () => {
            state.logger.deferred_logs.push({
                level: 'info',
                data: 'test info',
            })
            state.logger.deferred_logs.push({
                level: 'INFO',
                data: 'test info, color',
            })
            state.logger.deferred_logs.push({
                level: 'WARN',
                data: 'test warn, color',
            })
            assert.ok(state.logger.dump_logs(0))
            assert.ok(state.logger.deferred_logs.length === 0)
        })
    })

    describe('colors', () => {
        it('colors', () => {
            assert.ok(state.logger.colors)
        })

        it('colorize', () => {
            assert.ok(state.logger.colorize)
            assert.equal('function', typeof state.logger.colorize)
            assert.equal('error', state.logger.colorize('bad-color', 'error'))
            const expected = util.inspect.colors ? '\u001b[34mgood\u001b[39m' : 'good'
            assert.equal(expected, state.logger.colorize('blue', 'good'))
        })
    })

    describe('log_if_level', () => {
        it('is a function', () => {
            assert.equal(typeof state.logger.log_if_level, 'function')
        })

        it('returns a logging function', () => {
            state.logger.loglevel = 9
            const f = state.logger.log_if_level('INFO', 'LOGINFO')
            assert.equal(typeof f, 'function')
        })

        // Each of these runs independently with a fresh deferred_logs
        for (const [label, msg] of [
            ['string', 'test info message'],
            ['null', null],
            ['false', false],
            ['0 (falsy number)', 0],
        ]) {
            it(`logs ${label} value and appends to deferred_logs`, () => {
                state.logger.loglevel = 9
                state.logger.deferred_logs = []
                const f = state.logger.log_if_level('INFO', 'LOGINFO')
                assert.ok(f(msg))
                assert.equal(state.logger.deferred_logs.length, 1)
            })
        }

        it('records correct level in deferred log entry', () => {
            state.logger.loglevel = 9
            state.logger.deferred_logs = []
            const f = state.logger.log_if_level('INFO', 'LOGINFO')
            f('test info message')
            assert.equal(state.logger.deferred_logs[0].level, 'INFO')
        })
    })

    describe('add_log_methods', () => {
        it('ignores non-objects', () => {
            assert.equal(undefined, state.logger.add_log_methods(''))
            assert.equal(
                undefined,
                state.logger.add_log_methods(function foo() {}),
            )
        })

        it('adds functions to an object', () => {
            const testObj = {}
            state.logger.add_log_methods(testObj)
            const levels = ['DATA', 'PROTOCOL', 'DEBUG', 'INFO', 'NOTICE', 'WARN', 'ERROR', 'CRIT', 'ALERT', 'EMERG']
            for (const level of levels) {
                assert.ok('function' === typeof testObj[`log${level.toLowerCase()}`])
            }
        })
    })
})


const __cjsDefault = module.exports
export default __cjsDefault
