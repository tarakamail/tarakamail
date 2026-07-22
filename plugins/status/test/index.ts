import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'
import assert from 'node:assert/strict'
import fixtures from '@tarakamail/test-fixtures'
import outbound from '@tarakamail/outbound'
import { describe, it, beforeEach, afterEach } from 'vitest'
import { TimerQueue } from '@tarakamail/core/utils'

const state = {}
'use strict'


const { makeConnection, makePlugin } = fixtures


const _setUp = () => {
    state.plugin = makePlugin('status', { register: false })
    state.plugin.outbound = outbound

    state.connection = makeConnection()
    state.connection.remote.isLocal = true
}

describe('status', () => {
    describe('register', () => {
        beforeEach(_setUp)

        it('loads the status plugin', () => {
            assert.equal('status', state.plugin.name)
        })
    })

    describe('access', () => {
        beforeEach(_setUp)

        it('remote', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            state.connection.remote.isLocal = false
            state.plugin.hookUnrecognizedCommand(
                (code) => {
                    assert.equal(DENY, code)
                    done()
                },
                state.connection,
                ['STATUS', 'POOL LIST'],
            )

}))
    })

    describe('pools', () => {
        beforeEach(_setUp)

        it('list_pools', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            state.connection.respond = (code, message) => {
                const data = JSON.parse(message)
                assert.equal('object', typeof data) // there should be one pools array for noncluster and more for cluster
                done()
            }
            state.plugin.hookUnrecognizedCommand(() => {}, state.connection, ['STATUS', 'POOL LIST'])

}))
    })

    describe('queues', () => {
        beforeEach(_setUp)
        afterEach(() => outbound.tempFailQueue?.shutdown?.())

        it('inspect_queue', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            // should list delivery_queue and temp_fail_queue per cluster children
            outbound.tempFailQueue = new TimerQueue(10)
            outbound.tempFailQueue.add('file1', 100, () => {})
            outbound.tempFailQueue.add('file2', 100, () => {})

            state.connection.respond = (code, message) => {
                const data = JSON.parse(message)
                assert.equal(0, data.deliveryQueue.length)
                assert.equal(2, data.tempFailQueue.length)
                done()
            }
            state.plugin.hookUnrecognizedCommand(() => {}, state.connection, ['STATUS', 'QUEUE INSPECT'])

}))

        it('stat_queue', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            // should list files only
            state.connection.respond = (code, message) => {
                const data = JSON.parse(message)
                assert.ok(/^\d+\/\d+\/\d+$/.test(data))
                done()
            }
            state.plugin.hookUnrecognizedCommand(() => {}, state.connection, ['STATUS', 'QUEUE STATS'])

}))

        it('list_queue', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            // should list files only
            state.plugin.outbound = { ...outbound, listQueue: async () => [] }
            state.connection.respond = (code, message) => {
                const data = JSON.parse(message)
                assert.equal(0, data.length)
                done()
            }
            state.plugin.hookUnrecognizedCommand(() => {}, state.connection, ['STATUS', 'QUEUE LIST'])

}))

        it('discard_from_queue', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            const self = state

            outbound.tempFailQueue = new TimerQueue(10)
            outbound.tempFailQueue.add('file1', 10, () => {
                assert.ok(false, 'This callback should not be called')
                done()
            })

            outbound.tempFailQueue.add('file2', 2000, () => {})

            state.plugin.hookUnrecognizedCommand(
                () => {
                    self.connection.respond = (code, message) => {
                        const data = JSON.parse(message)
                        assert.equal(1, data.tempFailQueue.length)
                        done()
                    }
                    self.plugin.hookUnrecognizedCommand(() => {}, self.connection, ['STATUS', 'QUEUE INSPECT'])
                },
                state.connection,
                ['STATUS', 'QUEUE DISCARD file1'],
            )

}))

        it('push_email_at_queue', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            const timeout = setTimeout(() => {
                assert.ok(false, 'Timeout')
                done()
            }, 1000)

            outbound.tempFailQueue.add('file', 1500, () => {
                clearTimeout(timeout)

                assert.ok(true)
                done()
            })

            state.plugin.hookUnrecognizedCommand(() => {}, state.connection, ['STATUS', 'QUEUE PUSH file'])

}))
    })

    describe('merge_worker_responses', () => {
        beforeEach(_setUp)

        it('POOL LIST merges objects from all workers', () => {
            const result = JSON.parse(
                JSON.stringify(
                    state.plugin.mergeWorkerResponses('POOL LIST', [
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
            const result = JSON.parse(JSON.stringify(state.plugin.mergeWorkerResponses('POOL LIST', [{}, {}, {}])))
            assert.deepEqual(result, {})
        })

        it('QUEUE INSPECT merges queues from all workers', () => {
            const result = JSON.parse(
                JSON.stringify(
                    state.plugin.mergeWorkerResponses('QUEUE INSPECT', [
                        { deliveryQueue: [{ id: 'a' }], tempFailQueue: [{ id: 'x', fireTime: 1 }] },
                        { deliveryQueue: [{ id: 'b' }], tempFailQueue: [] },
                        { deliveryQueue: [], tempFailQueue: [{ id: 'y', fireTime: 2 }] },
                    ]),
                ),
            )
            assert.deepEqual(result, {
                deliveryQueue: [{ id: 'a' }, { id: 'b' }],
                tempFailQueue: [
                    { id: 'x', fireTime: 1 },
                    { id: 'y', fireTime: 2 },
                ],
            })
        })

        it('QUEUE INSPECT with all empty queues returns empty lists', () => {
            const result = JSON.parse(
                JSON.stringify(
                    state.plugin.mergeWorkerResponses('QUEUE INSPECT', [
                        { deliveryQueue: [], tempFailQueue: [] },
                        { deliveryQueue: [], tempFailQueue: [] },
                    ]),
                ),
            )
            assert.deepEqual(result, { deliveryQueue: [], tempFailQueue: [] })
        })

        it('QUEUE STATS sums across workers', () => {
            const result = state.plugin.mergeWorkerResponses('QUEUE STATS', ['1/2/3', '0/1/0', '2/0/1'])
            assert.equal(result, '3/3/4')
        })

        it('QUEUE STATS with all zeros', () => {
            const result = state.plugin.mergeWorkerResponses('QUEUE STATS', ['0/0/0', '0/0/0', '0/0/0'])
            assert.equal(result, '0/0/0')
        })

        it('unknown command returns results array unchanged', () => {
            const result = state.plugin.mergeWorkerResponses('POOL UNKNOWN', [{ foo: 1 }, { foo: 2 }])
            assert.equal(result.length, 2)
        })
    })
})
