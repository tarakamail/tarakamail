import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'

import net from 'node:net'

import ipaddr from 'ipaddr.js'

// p0f v3 client - http://lcamtuf.coredump.cx/p0f3/

class P0FClient {
  constructor(path) {
    this.sock = null
    this.sendQueue = []
    this.receiveQueue = []
    this.recvBuffer = Buffer.alloc(0)
    this.connected = false
    this.ready = false
    this.socketHasError = false
    this.restartInterval = false

    this.connect(path)
  }

  connect(path) {
    // each (re)connect attempt starts clean so queries arriving while we
    // reconnect get queued and drained, rather than failing fast.
    this.socketHasError = false
    this.sock = net.createConnection(path)
    this.sock.setTimeout(5 * 1000)

    this.sock.on('connect', () => {
      this.sock.setTimeout(30 * 1000)
      this.connected = true
      this.socketHasError = false
      this.ready = true
      if (this.restartInterval) {
        clearInterval(this.restartInterval)
        this.restartInterval = false
      }
      this.processSendQueue()
    })

    this.sock.on('data', (data) => {
      this.recvBuffer = Buffer.concat([this.recvBuffer, data])
      while (this.recvBuffer.length >= 232) {
        const frame = this.recvBuffer.subarray(0, 232)
        this.recvBuffer = this.recvBuffer.subarray(232)
        try {
          this.decodeResponse(frame)
        } catch (err) {
          if (err?.message !== 'unexpected data received') throw err
        }
      }
      // subarray() keeps a view of the full backing allocation; copy the
      // unparsed remainder into a fresh buffer so a large chunk isn't held.
      this.recvBuffer = Buffer.from(this.recvBuffer)
    })

    this.sock.on('drain', () => {
      this.ready = true
      this.processSendQueue()
    })

    // a stalled socket emits 'timeout' but stays open; surface it as an error
    // so queued callbacks fail fast instead of hanging the calling hook.
    this.sock.on('timeout', () => {
      this.sock.destroy(new Error('socket timeout'))
    })

    this.sock.on('error', (error) => {
      this.connected = false
      this.ready = false
      error.message = `${error.message} (socket: ${path})`
      this.socketHasError = error
      // drop partial bytes so they can't corrupt the next connection's frame
      this.recvBuffer = Buffer.alloc(0)
      this.sock.destroy()

      // Try and reconnect
      if (!this.restartInterval) {
        this.restartInterval = setInterval(() => {
          this.connect(path)
        }, 5 * 1000)
      }
      while (this.receiveQueue.length) {
        const item = this.receiveQueue.shift()
        item.cb(this.socketHasError)
      }
      this.processSendQueue()
    })
  }

  shutdown() {
    if (this.restartInterval) {
      clearInterval(this.restartInterval)
    }
  }

  decodeResponse(data) {
    function decodeString(data2, start, end) {
      let str = ''
      for (let a = start; a < end; a++) {
        const b = data2.readUInt8(a)
        if (b === 0x0) break
        str = str + String.fromCharCode(b)
      }
      return str
    }

    if (this.receiveQueue.length <= 0) {
      throw new Error('unexpected data received')
    }
    const item = this.receiveQueue.shift()

    ///////////////////
    // Decode packet //
    ///////////////////

    // Response magic dword (0x50304602), native endian.
    if (data.readUInt32LE(0) !== 0x50304602) {
      return item.cb(new Error('bad response magic!'))
    }

    // Status dword: 0x00 for 'bad query', 0x10 for 'OK', and 0x20 for 'no match'
    const st = data.readUInt32LE(4)
    switch (st) {
      case 0x00:
        return item.cb(new Error('bad query'))
      case 0x10: {
        const p0f = {
          query: item.ip,
          firstSeen: data.readUInt32LE(8),
          lastSeen: data.readUInt32LE(12),
          totalConn: data.readUInt32LE(16),
          uptimeMin: data.readUInt32LE(20),
          upModDays: data.readUInt32LE(24),
          lastNat: data.readUInt32LE(28),
          lastChg: data.readUInt32LE(32),
          distance: data.readInt16LE(36),
          badSw: data.readUInt8(38),
          osMatchQ: data.readUInt8(39),
          osName: decodeString(data, 40, 72),
          osFlavor: decodeString(data, 72, 104),
          httpName: decodeString(data, 104, 136),
          httpFlavor: decodeString(data, 136, 168),
          linkType: decodeString(data, 168, 200),
          language: decodeString(data, 200, 232),
        }
        return item.cb(null, p0f)
      }
      case 0x20:
        return item.cb(null, null)
      default:
        return item.cb(new Error(`unknown status: ${st}`))
    }
  }

  query(ip, cb) {
    if (this.socketHasError) {
      return cb(this.socketHasError)
    }
    const addr = ipaddr.parse(ip)
    const bytes = addr.toByteArray()
    const buf = Buffer.alloc(21)
    buf.writeUInt32LE(0x50304601, 0) // query magic
    buf.writeUInt8(addr.kind() === 'ipv6' ? 0x6 : 0x4, 4)
    for (let i = 0; i < bytes.length; i++) {
      buf.writeUInt8(bytes[i], 5 + i)
    }
    // enqueue and drain on connect rather than failing fast.
    if (!this.connected || !this.ready) {
      this.sendQueue.push({ ip, cb, buf })
      return
    }
    this.receiveQueue.push({ ip, cb })
    if (!this.sock.write(buf)) this.ready = false
  }

  processSendQueue() {
    while (this.sendQueue.length) {
      if (this.socketHasError) {
        const item = this.sendQueue.shift()
        item.cb(this.socketHasError)
        continue
      }
      if (!this.ready) break
      const item = this.sendQueue.shift()
      this.receiveQueue.push({ ip: item.ip, cb: item.cb })
      if (!this.sock.write(item.buf)) {
        this.ready = false
      }
    }
  }
}


function register() {
  this.loadP0fIni()

  this.registerHook('init_master', 'start_p0f_client')
  this.registerHook('init_child', 'start_p0f_client')

  this.registerHook('lookup_rdns', 'query_p0f')
  this.registerHook('data_post', 'add_p0f_header')
}

function loadP0fIni() {
  this.cfg = this.config.get('p0f.ini', () => {
    this.loadP0fIni()
  })
}

function startP0fClient(next, server) {
  if (!this.cfg.main.socketPath) {
    server.logerror('main.socket_path not defined in p0f.ini!')
    return next()
  }
  // Start p0f process
  server.notes.p0fClient = new P0FClient(this.cfg.main.socketPath)
  next()
}

let queryP0f = function onLookup(next, connection) {
  if (connection.remote.isPrivate) return next()

  if (!connection.server.notes.p0fClient) {
    connection.logerror(this, 'missing p0f client')
    return next()
  }

  connection.server.notes.p0fClient.query(connection.remote.ip, (err, result) => {
    if (err) {
      connection.results.add(this, { err: err.message })
      return next()
    }

    if (!result) {
      connection.results.add(this, { err: 'no p0f results' })
      return next()
    }

    connection.loginfo(this, formatResults(result))
    connection.results.add(this, result)
    next()
  })
}

function formatResults(r) {
  const data = []
  if (r.osName) data.push(`os="${r.osName} ${r.osFlavor}"`)
  if (r.linkType) data.push(`link_type="${r.linkType}"`)
  if (r.distance) data.push(`distance=${r.distance}`)
  if (r.totalConn) data.push(`total_conn=${r.totalConn}`)
  if (r.lastNat) data.push(`shared_ip=${r.lastNat === 0 ? 'N' : 'Y'}`)
  return data.join(' ')
}

function addP0fHeader(next, connection) {
  if (connection.remote.isPrivate) return next()

  const headerName = this.cfg.main.addHeader
  if (!headerName) {
    connection.logdebug(this, 'header disabled in ini')
    return next()
  }

  connection.transaction.removeHeader(headerName)
  const result = connection.results.get('p0f')
  if (!result || !result.osName) {
    connection.results.add(this, { err: 'no p0f note' })
    return next()
  }

  connection.logdebug(this, 'adding header')
  connection.transaction.addHeader(headerName, formatResults(result))

  next()
}

export { P0FClient, addP0fHeader, loadP0fIni, queryP0f, register, startP0fClient }

const plugin = { P0FClient, addP0fHeader, loadP0fIni, queryP0f, register, startP0fClient }
export default plugin
