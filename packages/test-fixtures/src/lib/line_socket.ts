import { createRequire as __createRequire } from 'node:module'
import { fileURLToPath as __fileURLToPath } from 'node:url'
import { dirname as __pathDirname } from 'node:path'
import * as __cjsImport0 from './stub'

const __nativeRequire = __createRequire(import.meta.url)
const require = (specifier) => {
  switch (specifier) {
    case './stub': return __cjsImport0.default ?? __cjsImport0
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
// A subclass of Socket which reads data by line

const Events = require('node:events')

const stub = require('./stub')

const LINE_REGEXP = /^([^\n]*\n)/

class Socket extends Events {
  constructor(port, host) {
    super()

    this.port = port
    this.host = host
    this.setTimeout = stub()
    this.setKeepAlive = stub()
    this.destroy = stub()
    this.writable = true
    this.readable = true

    // Setup line processor
    setupLineProcessor(this)
  }

  write(data, encoding, callback) {
    this.emit('data', data)
    if (callback) callback()
    return true
  }

  end(data, encoding, callback) {
    if (data) {
      this.write(data, encoding)
    }
    this.writable = false
    this.emit('end')
    if (callback) callback()
  }
}

function setupLineProcessor(socket) {
  let currentData = ''

  socket.on('data', function onSocketData(data) {
    currentData += data
    let results
    while ((results = LINE_REGEXP.exec(currentData))) {
      const thisLine = results[1]
      currentData = currentData.slice(thisLine.length)
      socket.emit('line', thisLine)
    }
  })

  socket.on('end', function onSocketEnd() {
    if (currentData.length) {
      socket.emit('line', currentData)
    }
    currentData = ''
  })
}

exports.Socket = Socket

exports.connect = function (port, host, cb) {
  const sock = new Socket(port, host)
  if (cb) {
    sock.on('connect', cb)
  }
  return sock
}


const __cjsDefault = module.exports
export default __cjsDefault
const __cjsNamed0 = __cjsDefault.Socket
export { __cjsNamed0 as Socket }
const __cjsNamed1 = __cjsDefault.connect
export { __cjsNamed1 as connect }
