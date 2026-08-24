import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'
import { describe, it, beforeEach, afterEach } from 'vitest'
import { makeConnection, makePlugin } from '@tarakamail/test-fixtures'

import { P0FClient } from '../src/index'
  import { EventEmitter as EventEmitter } from 'node:events'
import assert from 'node:assert'

import sinon from 'sinon'

const testState = {}
  import net from 'node:net'

// npm modules

function stubNetConnection() {

  const fakeSock = new EventEmitter()
  fakeSock.setTimeout = sinon.stub()
  fakeSock.write = sinon.stub().returns(true)
  fakeSock.destroy = sinon.stub()
  sinon.stub(net, 'createConnection').returns(fakeSock)
  return fakeSock
}

// a valid 232-byte p0f v3 "OK" (0x10) response
function okResponse(osName = 'Linux', flavor = '3.x') {
  const b = Buffer.alloc(232)
  b.writeUInt32LE(0x50304602, 0) // response magic
  b.writeUInt32LE(0x10, 4) // status OK
  b.writeUInt32LE(42, 16) // total_conn
  b.write(osName, 40)
  b.write(flavor, 72)
  return b
}

let plugin, connection, next

beforeEach(() => {
  plugin = makePlugin('p0f')
  connection = makeConnection({ withTxn: true })
  next = sinon.spy()
})

afterEach(() => sinon.restore())

describe('p0f', () => {
  it('loads', () => {
    assert.ok(plugin)
  })

  it('registers', () => {
    const loadP0fIniSpy = sinon.spy(plugin, 'loadP0fIni')
    assert.strictEqual('function', typeof plugin.register)

    plugin.register()

    assert.ok(loadP0fIniSpy.calledOnce)
  })

  it('registers hooks', () => {
    assert.deepStrictEqual(plugin.hooks['init_master'], ['start_p0f_client'])
    assert.deepStrictEqual(plugin.hooks['init_child'], ['start_p0f_client'])
    assert.deepStrictEqual(plugin.hooks['lookup_rdns'], ['query_p0f'])
    assert.deepStrictEqual(plugin.hooks['data_post'], ['add_p0f_header'])
  })
})

describe('load_p0f_ini', () => {
  it('loads p0f.ini from config/p0f.ini', () => {
    plugin.loadP0fIni()
    assert.ok(plugin.cfg)
    assert.ok(plugin.cfg.main)
  })
})

describe('start_p0f_client', () => {
  let next, server

  beforeEach(() => {
    next = sinon.spy()

    server = {
      logerror: sinon.stub(),
      notes: {},
    }
  })

  it('will return if missing socket_path', () => {
    plugin.startP0fClient(next, server)

    sinon.assert.calledOnce(next)
  })
})

describe('query_p0f', () => {
  beforeEach(() => {
    connection.remote.isPrivate = false
    connection.remote.ip = '1.2.3.4'
    connection.server.notes = {}
  })

  it('ignores private IPs', async () => {
    connection.remote = { isPrivate: true }

    await plugin.queryP0f(next, connection)

    sinon.assert.calledOnceWithExactly(next)
  })

  it('calls next if p0f client is missing', async () => {
    await plugin.queryP0f(next, connection)

    sinon.assert.calledOnceWithExactly(next)
  })

  it('stores error result when p0f query fails', async () => {
    connection.server.notes = {
      p0fClient: { query: sinon.stub().callsFake((_ip, cb) => cb(new Error('connection refused'))) },
    }

    await plugin.queryP0f(next, connection)

    const result = connection.results.get('p0f')
    assert.ok(result.err)
    sinon.assert.calledOnceWithExactly(next)
  })

  it('stores error result when p0f returns no match', async () => {
    connection.server.notes = {
      p0fClient: { query: sinon.stub().callsFake((_ip, cb) => cb(null, null)) },
    }

    await plugin.queryP0f(next, connection)

    const result = connection.results.get('p0f')
    assert.ok(result.err)
    sinon.assert.calledOnceWithExactly(next)
  })

  it('stores p0f result on success', async () => {
    connection.server.notes = {
      p0fClient: {
        query: sinon.stub().callsFake((_ip, cb) =>
          cb(null, {
            osName: 'Linux',
            osFlavor: '3.x',
            linkType: 'Ethernet',
            distance: 2,
            totalConn: 10,
            lastNat: 0,
          }),
        ),
      },
    }

    await plugin.queryP0f(next, connection)

    const result = connection.results.get('p0f')
    assert.strictEqual(result.osName, 'Linux')
    sinon.assert.calledOnceWithExactly(next)
  })
})

describe('add_p0f_header', () => {
  let logdebugSpy, removeHeaderSpy

  beforeEach(() => {
    connection.results.add({ name: 'p0f' }, { osName: 'BeOS', osFlavor: 'forever' })

    logdebugSpy = sinon.spy(connection, 'logdebug')
    removeHeaderSpy = sinon.spy(connection.transaction, 'removeHeader')
  })

  it('ignores private IPs', async () => {
    connection.remote.isPrivate = true

    await plugin.addP0fHeader(next, connection)

    sinon.assert.calledOnceWithExactly(next)
    sinon.assert.notCalled(logdebugSpy)
    sinon.assert.notCalled(removeHeaderSpy)
  })

  it('skips adding a header', async () => {
    await plugin.addP0fHeader(next, connection)

    sinon.assert.calledOnceWithExactly(logdebugSpy, plugin, 'header disabled in ini')
    sinon.assert.calledOnceWithExactly(next)
  })

  it('adds a header when data exists', async () => {
    plugin.cfg.main.addHeader = 'X-p0f-Result'

    await plugin.addP0fHeader(next, connection)

    sinon.assert.calledOnceWithExactly(removeHeaderSpy, 'X-p0f-Result')
    sinon.assert.calledOnceWithExactly(next)
    assert.equal(connection.transaction.header.get('X-p0f-Result'), `os="BeOS forever"`)
  })

  it('records error when result exists but has no os_name', async () => {
    plugin.cfg.main.addHeader = 'X-p0f-Result'

    // Use a fresh connection so the beforeEach os_name doesn't bleed in
    const conn = makeConnection({ withTxn: true })
    conn.results.add({ name: 'p0f' }, { linkType: 'Ethernet' })

    await plugin.addP0fHeader(next, conn)

    sinon.assert.calledOnceWithExactly(next)
    //assert.equal(testState.connection.transaction.header.headers['x-p0f-result'], undefined)
    assert.ok(conn.results.has(plugin, 'err', 'no p0f note'))
    assert.equal(conn.transaction.header.get('X-p0f-Result').length, 0)
  })
})

describe('P0FClient.decode_response', () => {
  function makeOkBuffer({ osName = '', osFlavor = '' } = {}) {
    const buf = Buffer.alloc(232, 0)
    buf.writeUInt32LE(0x50304602, 0) // response magic
    buf.writeUInt32LE(0x10, 4) // status OK
    buf.write(osName, 40, 32, 'ascii')
    buf.write(osFlavor, 72, 32, 'ascii')
    return buf
  }

  let client

  beforeEach(() => {
    stubNetConnection()
    client = new P0FClient('/tmp/fake.sock')
  })

  it('throws when receive_queue is empty', () => {
    const buf = makeOkBuffer()
    assert.throws(() => client.decodeResponse(buf), /unexpected data received/)
  })

  it('returns error on bad magic', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    client.receiveQueue.push({
      ip: '1.2.3.4',
      cb: (err) => {
        assert.ok(err)
        assert.ok(/bad response magic/.test(err.message))
        done()
      },
    })

    const buf = Buffer.alloc(232, 0)
    buf.writeUInt32LE(0xdeadbeef, 0)
    buf.writeUInt32LE(0x10, 4)
    client.decodeResponse(buf)

}))

  it('returns error on bad query status (0x00)', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    client.receiveQueue.push({
      ip: '1.2.3.4',
      cb: (err) => {
        assert.ok(err)
        assert.ok(/bad query/.test(err.message))
        done()
      },
    })

    const buf = Buffer.alloc(232, 0)
    buf.writeUInt32LE(0x50304602, 0)
    buf.writeUInt32LE(0x00, 4)
    client.decodeResponse(buf)

}))

  it('returns null on no-match status (0x20)', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    client.receiveQueue.push({
      ip: '1.2.3.4',
      cb: (err, result) => {
        assert.equal(err, null)
        assert.equal(result, null)
        done()
      },
    })

    const buf = Buffer.alloc(232, 0)
    buf.writeUInt32LE(0x50304602, 0)
    buf.writeUInt32LE(0x20, 4)
    client.decodeResponse(buf)

}))

  it('decodes OS name and flavor on OK status (0x10)', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    client.receiveQueue.push({
      ip: '1.2.3.4',
      cb: (err, result) => {
        assert.equal(err, null)
        assert.strictEqual(result.osName, 'Linux')
        assert.strictEqual(result.osFlavor, '3.x')
        assert.strictEqual(result.query, '1.2.3.4')
        done()
      },
    })

    client.decodeResponse(makeOkBuffer({ osName: 'Linux', osFlavor: '3.x' }))

}))

  it('surfaces an unknown status code to the caller', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    client.receiveQueue.push({
      ip: '1.2.3.4',
      cb: (err) => {
        assert.ok(/unknown status/.test(err.message))
        done()
      },
    })

    const buf = Buffer.alloc(232, 0)
    buf.writeUInt32LE(0x50304602, 0)
    buf.writeUInt32LE(0xff, 4)
    client.decodeResponse(buf)

}))

  it('reassembles a response split across two TCP chunks', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    client.receiveQueue.push({
      ip: '1.2.3.4',
      cb: (err, p0f) => {
        assert.equal(err, null)
        assert.equal(p0f.osName, 'Linux')
        done()
      },
    })
    const frame = makeOkBuffer({ osName: 'Linux', osFlavor: '3.x' })
    // simulate the kernel handing us the frame in two pieces
    client.sock.emit('data', frame.subarray(0, 100))
    client.sock.emit('data', frame.subarray(100))

}))

  it('surfaces a bad frame to the queued caller via the data handler', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    client.receiveQueue.push({
      ip: '1.2.3.4',
      cb: (err) => {
        assert.ok(err)
        done()
      },
    })
    const bad = Buffer.alloc(232, 0xff) // bad response magic
    client.sock.emit('data', bad)

}))

  it('drops an unexpected frame with no pending caller', () => {
    // empty receive_queue -> decode_response throws -> data handler swallows it
    assert.equal(client.receiveQueue.length, 0)
    const frame = makeOkBuffer({ osName: 'Linux', osFlavor: '3.x' })
    assert.doesNotThrow(() => client.sock.emit('data', frame))
  })
})

describe('P0FClient.query', () => {
  let client

  beforeEach(() => {
    stubNetConnection()
    client = new P0FClient('/tmp/fake.sock')
    client.connected = true
    client.ready = true
  })

  it('calls cb with error when socket has error', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    const socketErr = new Error('broken pipe')
    client.socketHasError = socketErr

    client.query('1.2.3.4', (err) => {
      assert.strictEqual(err, socketErr)
      done()
    })

}))

  it('queues the request when not yet connected (C2)', () => {
    client.connected = false
    client.ready = false

    client.query('1.2.3.4', sinon.stub())

    assert.strictEqual(client.sendQueue.length, 1)
    assert.strictEqual(client.sendQueue[0].ip, '1.2.3.4')
    assert.strictEqual(client.receiveQueue.length, 0)
  })

  it('queues request to send_queue when socket not ready', () => {
    client.ready = false

    client.query('1.2.3.4', sinon.stub())

    assert.strictEqual(client.sendQueue.length, 1)
    assert.strictEqual(client.sendQueue[0].ip, '1.2.3.4')
  })

  it('pushes to receive_queue and writes socket when ready', () => {
    client.query('1.2.3.4', sinon.stub())

    assert.strictEqual(client.receiveQueue.length, 1)
    assert.strictEqual(client.receiveQueue[0].ip, '1.2.3.4')
  })
})

describe('P0FClient lifecycle', () => {
  let sock
  let client

  beforeEach(() => {
    sock = stubNetConnection()
    client = new P0FClient('/tmp/fake.sock')
  })

  afterEach(() => client.shutdown())

  it("'connect' marks ready and drains the send queue", () => {
    // connected but not yet ready -> request lands in send_queue
    client.connected = true
    client.ready = false
    client.query('8.8.8.8', sinon.stub())
    assert.equal(client.sendQueue.length, 1)

    sock.emit('connect')

    assert.equal(client.connected, true)
    assert.equal(client.ready, true)
    assert.equal(client.sendQueue.length, 0) // flushed
    assert.equal(client.receiveQueue.length, 1)
  })

  it("'data' decodes a response and invokes the queued cb", () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    sock.emit('connect')
    client.query('8.8.8.8', (err, res) => {
      assert.ifError(err)
      assert.equal(res.osName, 'Linux')
      assert.equal(res.totalConn, 42)
      done()
    })
    sock.emit('data', okResponse('Linux'))

}))

  it("'data' splits multiple 232-byte records", () => {
    sock.emit('connect')
    const cbs = [sinon.stub(), sinon.stub()]
    client.query('1.1.1.1', cbs[0])
    client.query('2.2.2.2', cbs[1])
    sock.emit('data', Buffer.concat([okResponse('A'), okResponse('B')]))
    assert.ok(cbs[0].calledOnce)
    assert.ok(cbs[1].calledOnce)
  })

  it("'drain' re-readies and processes the queue", () => {
    sock.emit('connect')
    client.ready = false
    sock.emit('drain')
    assert.equal(client.ready, true)
  })

  it("'error' fails queued requests and schedules a reconnect", () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    sock.emit('connect')
    client.receiveQueue.push({
      ip: '9.9.9.9',
      cb: (err) => {
        assert.ok(err)
        assert.match(err.message, /socket: \/tmp\/fake\.sock/)
        assert.ok(client.restartInterval) // reconnect scheduled
        done()
      },
    })
    sock.emit('error', new Error('ECONNRESET'))
    assert.equal(client.connected, false)

}))

  it("'error' clears partial recv_buffer", () => {
    sock.emit('connect')
    client.recvBuffer = Buffer.from([1, 2, 3]) // partial frame in flight
    sock.emit('error', new Error('ECONNRESET'))
    assert.equal(client.recvBuffer.length, 0)
  })

  it('queues queries while reconnecting afterAll an error', () => {
    sock.emit('connect')
    sock.emit('error', new Error('ECONNRESET'))
    assert.ok(client.socketHasError) // failed, awaiting reconnect

    client.connect('/tmp/fake.sock') // reconnect attempt clears the error
    assert.equal(client.socketHasError, false)

    client.query('8.8.8.8', sinon.stub())
    assert.equal(client.sendQueue.length, 1) // queued, not failed fast
    assert.equal(client.receiveQueue.length, 0)
  })

  it('reschedules reconnect afterAll a successful reconnect', () => {
    sock.emit('connect')
    sock.emit('error', new Error('ECONNRESET'))
    assert.ok(client.restartInterval) // first reconnect scheduled

    sock.emit('connect') // reconnect succeeds, interval cleared
    assert.equal(client.restartInterval, false)

    sock.emit('error', new Error('ECONNRESET again'))
    assert.ok(client.restartInterval) // a fresh reconnect is scheduled
  })

  it("'timeout' destroys the socket with an error", () => {
    sock.emit('connect')
    sock.emit('timeout')
    assert.ok(sock.destroy.calledOnce)
    assert.ok(sock.destroy.firstCall.args[0] instanceof Error)
    assert.match(sock.destroy.firstCall.args[0].message, /timeout/)
  })

  it('process_send_queue fails queued items when socket has error', () => {
    const cb = sinon.stub()
    client.socketHasError = new Error('dead')
    client.sendQueue.push({ ip: '5.5.5.5', cb, buf: Buffer.alloc(21) })
    client.processSendQueue()
    assert.ok(cb.calledOnceWith(client.socketHasError))
  })
})

describe('start_p0f_client', () => {
  afterEach(() => sinon.restore())

  it('creates a P0FClient when socket_path is configured', () => {
    stubNetConnection()
    plugin.cfg.main.socketPath = '/tmp/p0f.sock'
    const server = { notes: {}, logerror: sinon.stub() }
    const nextSpy = sinon.spy()
    plugin.startP0fClient(nextSpy, server)
    assert.ok(server.notes.p0fClient instanceof P0FClient)
    assert.ok(nextSpy.calledOnce)
    server.notes.p0fClient.shutdown()
  })
})
