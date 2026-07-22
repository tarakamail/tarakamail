import RedisMemoryServer from 'redis-memory-server'

import { randomInt } from 'node:crypto'

const firstTestPort = 20_000
const lastTestPort = 49_151
const maxStartAttempts = 10

export async function createRedisTestServer() {
  let lastError

  for (let attempt = 0; attempt < maxStartAttempts; attempt++) {
    // redis-memory-server normally discovers a free port before spawning Redis,
    // which leaves a race between independent Vitest invocations. Supplying a
    // random candidate and retrying makes that race recoverable across processes.
    const server = await RedisMemoryServer.create({
      instance: { port: randomInt(firstTestPort, lastTestPort + 1) },
    })

    try {
      await server.start()
      const host = await server.getHost()
      const port = await server.getPort()

      return {
        host,
        port,
        url: `redis://${host}:${port}`,
        close: () => server.stop(),
      }
    } catch (error) {
      lastError = error
    }
  }

  throw lastError
}

export default { createRedisTestServer }
