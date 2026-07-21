import { createRequire as __createRequire } from 'node:module'
import { fileURLToPath as __fileURLToPath } from 'node:url'
import { dirname as __pathDirname } from 'node:path'
import * as __cjsImport0 from '@tarakamail/test-fixtures'
import * as __cjsImport1 from '@tarakamail/utils'
import * as __cjsImport2 from '@tarakamail/core/outbound'

const __nativeRequire = __createRequire(import.meta.url)
const require = (specifier) => {
  switch (specifier) {
    case '@tarakamail/test-fixtures': return __cjsImport0.default ?? __cjsImport0
    case '@tarakamail/utils': return __cjsImport1.default ?? __cjsImport1
    case '@tarakamail/core/outbound': return __cjsImport2.default ?? __cjsImport2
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

const assert = require('node:assert/strict')
const { describe, it, beforeEach, afterEach } = require('node:test')

const fixtures = require('@tarakamail/test-fixtures')
const { makeConnection, makePlugin } = fixtures
const outbound = require('@tarakamail/core/outbound')
const { TimerQueue } = require('@tarakamail/utils')

const _set_up = () => {
    state.plugin = makePlugin('status', { register: false })
    state.plugin.outbound = outbound

    state.connection = makeConnection()
    state.connection.remote.is_local = true
}

describe('status', () => {
    describe('register', () => {
        beforeEach(_set_up)

        it('loads the status plugin', () => {
            assert.equal('status', state.plugin.name)
        })
    })

    describe('access', () => {
        beforeEach(_set_up)

        it('remote', (t, done) => {
            state.connection.remote.is_local = false
            state.plugin.hook_unrecognized_command(
                (code) => {
                    assert.equal(DENY, code)
                    done()
                },
                state.connection,
                ['STATUS', 'POOL LIST'],
            )
        })
    })

    describe('pools', () => {
        beforeEach(_set_up)

        it('list_pools', (t, done) => {
            state.connection.respond = (code, message) => {
                const data = JSON.parse(message)
                assert.equal('object', typeof data) // there should be one pools array for noncluster and more for cluster
                done()
            }
            state.plugin.hook_unrecognized_command(() => {}, state.connection, ['STATUS', 'POOL LIST'])
        })
    })

    describe('queues', () => {
        beforeEach(_set_up)
        afterEach(() => outbound.temp_fail_queue?.shutdown?.())

        it('inspect_queue', (t, done) => {
            // should list delivery_queue and temp_fail_queue per cluster children
            outbound.temp_fail_queue = new TimerQueue(10)
            outbound.temp_fail_queue.add('file1', 100, () => {})
            outbound.temp_fail_queue.add('file2', 100, () => {})

            state.connection.respond = (code, message) => {
                const data = JSON.parse(message)
                assert.equal(0, data.delivery_queue.length)
                assert.equal(2, data.temp_fail_queue.length)
                done()
            }
            state.plugin.hook_unrecognized_command(() => {}, state.connection, ['STATUS', 'QUEUE INSPECT'])
        })

        it('stat_queue', (t, done) => {
            // should list files only
            state.connection.respond = (code, message) => {
                const data = JSON.parse(message)
                assert.ok(/^\d+\/\d+\/\d+$/.test(data))
                done()
            }
            state.plugin.hook_unrecognized_command(() => {}, state.connection, ['STATUS', 'QUEUE STATS'])
        })

        it('list_queue', (t, done) => {
            // should list files only
            state.plugin.outbound = { ...outbound, list_queue: async () => [] }
            state.connection.respond = (code, message) => {
                const data = JSON.parse(message)
                assert.equal(0, data.length)
                done()
            }
            state.plugin.hook_unrecognized_command(() => {}, state.connection, ['STATUS', 'QUEUE LIST'])
        })

        it('discard_from_queue', (t, done) => {
            const self = state

            outbound.temp_fail_queue = new TimerQueue(10)
            outbound.temp_fail_queue.add('file1', 10, () => {
                assert.ok(false, 'This callback should not be called')
                done()
            })

            outbound.temp_fail_queue.add('file2', 2000, () => {})

            state.plugin.hook_unrecognized_command(
                () => {
                    self.connection.respond = (code, message) => {
                        const data = JSON.parse(message)
                        assert.equal(1, data.temp_fail_queue.length)
                        done()
                    }
                    self.plugin.hook_unrecognized_command(() => {}, self.connection, ['STATUS', 'QUEUE INSPECT'])
                },
                state.connection,
                ['STATUS', 'QUEUE DISCARD file1'],
            )
        })

        it('push_email_at_queue', (t, done) => {
            const timeout = setTimeout(() => {
                assert.ok(false, 'Timeout')
                done()
            }, 1000)

            outbound.temp_fail_queue.add('file', 1500, () => {
                clearTimeout(timeout)

                assert.ok(true)
                done()
            })

            state.plugin.hook_unrecognized_command(() => {}, state.connection, ['STATUS', 'QUEUE PUSH file'])
        })
    })

    describe('merge_worker_responses', () => {
        beforeEach(_set_up)

        it('POOL LIST merges objects from all workers', () => {
            const result = JSON.parse(
                JSON.stringify(
                    state.plugin.merge_worker_responses('POOL LIST', [
                        { 'host1:25': { inUse: 1, size: 3 } },
                        { 'host2:25': { inUse: 0, size: 2 } },
                        {},
                    ]),
                ),
            )
            assert.deepEqual(result, {
                'host1:25': { inUse: 1, size: 3 },
                'host2:25': { inUse: 0, size: 2 },
            })
        })

        it('POOL LIST with all empty workers returns empty object', () => {
            const result = JSON.parse(JSON.stringify(state.plugin.merge_worker_responses('POOL LIST', [{}, {}, {}])))
            assert.deepEqual(result, {})
        })

        it('QUEUE INSPECT merges queues from all workers', () => {
            const result = JSON.parse(
                JSON.stringify(
                    state.plugin.merge_worker_responses('QUEUE INSPECT', [
                        { delivery_queue: [{ id: 'a' }], temp_fail_queue: [{ id: 'x', fire_time: 1 }] },
                        { delivery_queue: [{ id: 'b' }], temp_fail_queue: [] },
                        { delivery_queue: [], temp_fail_queue: [{ id: 'y', fire_time: 2 }] },
                    ]),
                ),
            )
            assert.deepEqual(result, {
                delivery_queue: [{ id: 'a' }, { id: 'b' }],
                temp_fail_queue: [
                    { id: 'x', fire_time: 1 },
                    { id: 'y', fire_time: 2 },
                ],
            })
        })

        it('QUEUE INSPECT with all empty queues returns empty lists', () => {
            const result = JSON.parse(
                JSON.stringify(
                    state.plugin.merge_worker_responses('QUEUE INSPECT', [
                        { delivery_queue: [], temp_fail_queue: [] },
                        { delivery_queue: [], temp_fail_queue: [] },
                    ]),
                ),
            )
            assert.deepEqual(result, { delivery_queue: [], temp_fail_queue: [] })
        })

        it('QUEUE STATS sums across workers', () => {
            const result = state.plugin.merge_worker_responses('QUEUE STATS', ['1/2/3', '0/1/0', '2/0/1'])
            assert.equal(result, '3/3/4')
        })

        it('QUEUE STATS with all zeros', () => {
            const result = state.plugin.merge_worker_responses('QUEUE STATS', ['0/0/0', '0/0/0', '0/0/0'])
            assert.equal(result, '0/0/0')
        })

        it('unknown command returns results array unchanged', () => {
            const result = state.plugin.merge_worker_responses('POOL UNKNOWN', [{ foo: 1 }, { foo: 2 }])
            assert.equal(result.length, 2)
        })
    })
})


const __cjsDefault = module.exports
export default __cjsDefault
