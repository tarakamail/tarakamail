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
'use strict'

// net.Socket subclass that emits 'line' for each newline-terminated chunk of
// incoming data. Uses the same line-processing logic exported as
// `add_line_processor` so callers can choose: extend the class for new sockets,
// or wire the helper onto an existing socket they already have.

const net = require('node:net')

function add_line_processor(socket, { max_line_length = 4 * 1024 * 1024 } = {}) {
  const line_regexp = /^([^\n]*\n)/
  let current_data = ''

  socket.on('data', (data) => {
    current_data += data

    if (current_data.length > max_line_length) {
      socket.emit('error', new Error(`Line length exceeded ${max_line_length} bytes`))
      current_data = ''
      return
    }

    let results
    while ((results = line_regexp.exec(current_data))) {
      const this_line = results[1]
      current_data = current_data.slice(this_line.length)
      socket.emit('line', this_line)
    }
  })

  socket.on('end', () => {
    if (current_data.length) socket.emit('line', current_data)
    current_data = ''
  })
}

class LineSocket extends net.Socket {
  constructor(options) {
    super(options)
    add_line_processor(this)
  }
}

module.exports = { LineSocket, add_line_processor }


const __cjsDefault = module.exports
export default __cjsDefault
const __cjsNamed0 = __cjsDefault.LineSocket
export { __cjsNamed0 as LineSocket }
const __cjsNamed1 = __cjsDefault.add_line_processor
export { __cjsNamed1 as add_line_processor }
