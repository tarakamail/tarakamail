import RedisMemoryServer from 'redis-memory-server'

export async function createRedisTestServer() {
  const server = await RedisMemoryServer.create()
  const host = await server.getHost()
  const port = await server.getPort()

  return {
    host,
    port,
    url: `redis://${host}:${port}`,
    close: () => server.stop(),
  }
}

export default { createRedisTestServer }
