import { EventEmitter } from "node:events"

class ChunkEmitter extends EventEmitter {
  constructor(bufferSize) {
    super()
    this.bufferSize = parseInt(bufferSize) || 64 * 1024
    this.buf = null
    this.pos = 0
    this.bufs = []
    this.bufsSize = 0
  }

  fill(input) {
    if (typeof input === 'string') input = Buffer.from(input)

    if (!this.buf) {
      this.bufs.push(input)
      this.bufsSize += input.length
      if (input.length + this.bufsSize > this.bufferSize) {
        this.buf = Buffer.alloc(this.bufferSize)
        const inNew = Buffer.concat(this.bufs, this.bufsSize)
        input = inNew
        this.bufs = []
        this.bufsSize = 0
      } else {
        return
      }
    }

    while (input.length > 0) {
      let remaining = this.bufferSize - this.pos
      if (remaining === 0) {
        this.emit('data', this.buf)
        this.buf = Buffer.alloc(this.bufferSize)
        this.pos = 0
        remaining = this.bufferSize
      }
      const toWrite = remaining > input.length ? input.length : remaining
      input.copy(this.buf, this.pos, 0, toWrite)
      this.pos += toWrite
      input = input.slice(toWrite)
    }
  }

  end(cb) {
    let emitted = false
    if (this.bufsSize > 0) {
      this.emit('data', Buffer.concat(this.bufs, this.bufsSize))
      emitted = true
    } else if (this.pos > 0) {
      this.emit('data', this.buf.slice(0, this.pos))
      emitted = true
    }
    this.buf = null
    this.pos = 0
    this.bufs = []
    this.bufsSize = 0
    if (typeof cb === 'function') cb()
    return emitted
  }
}

const api = ChunkEmitter

export default api
