import { createRequire as __createRequire } from 'node:module'
import { fileURLToPath as __fileURLToPath } from 'node:url'
import { dirname as __pathDirname } from 'node:path'

const __nativeRequire = __createRequire(import.meta.url)
const require = (specifier) => {
  switch (specifier) {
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
const { StringDecoder } = require('node:string_decoder')
const { Transform } = require('node:stream')

class CommentStripper extends Transform {
  constructor(options = {}) {
    super(options)

    this._encoding = options.encoding ?? 'utf8'
    this._separator = options.separator ?? '\n'
    this._buffer = ''
    this._decoder = new StringDecoder(this._encoding)

    this.bytes = options.bytes ?? 0
  }

  _transform(chunk, encoding, done) {
    this.bytes += chunk.length

    if (encoding !== this._encoding) {
      // this is likely 'buffer' when the source is a binary stream
      this._buffer += this._decoder.write(chunk)
    } else {
      // already decoded
      this._buffer += chunk
    }

    const lines = this._buffer.split(this._separator)
    this._buffer = lines.pop()

    for (const line of lines) {
      if (/^$/.test(line)) continue // blank lines
      if (/^\/\//.test(line)) continue // comments
      this.push(`${line}\n`)
    }

    done()
  }

  _flush(done) {
    // trailing text (after last separator)
    const rem = this._buffer.trim()
    if (rem) this.push(rem)
    this._buffer = ''
    done()
  }
}

module.exports = CommentStripper


const __cjsDefault = module.exports
export default __cjsDefault
