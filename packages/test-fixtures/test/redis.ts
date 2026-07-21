import assert from 'node:assert/strict'
import net from 'node:net'
import { afterAll, beforeAll, describe, it } from 'vitest'

import { createRedisTestServer } from '../src/lib/redis'

describe('createRedisTestServer', () => {
  let redis

  beforeAll(async () => {
    redis = await createRedisTestServer()
  })

  afterAll(async () => redis.close())

  it('starts a real Redis server on a dynamic port', async () => {
    assert.equal(redis.host, '127.0.0.1')
    assert.ok(redis.port > 0)

    const response = await new Promise<string>((resolve, reject) => {
      const socket = net.createConnection(redis.port, redis.host)
      socket.once('error', reject)
      socket.once('data', (data) => {
        socket.end()
        resolve(data.toString())
      })
      socket.once('connect', () => socket.write('*1\r\n$4\r\nPING\r\n'))
    })
    assert.equal(response, '+PONG\r\n')
  })
})
