import * as net from "node:net"

// net.Socket subclass that emits 'line' for each newline-terminated chunk of
// incoming data. Uses the same line-processing logic exported as
// `add_line_processor` so callers can choose: extend the class for new sockets,
// or wire the helper onto an existing socket they already have.

function addLineProcessor(socket, { maxLineLength = 4 * 1024 * 1024 } = {}) {
  const lineRegexp = /^([^\n]*\n)/
  let currentData = ''

  socket.on('data', (data) => {
    currentData += data

    if (currentData.length > maxLineLength) {
      socket.emit('error', new Error(`Line length exceeded ${maxLineLength} bytes`))
      currentData = ''
      return
    }

    let results
    while ((results = lineRegexp.exec(currentData))) {
      const thisLine = results[1]
      currentData = currentData.slice(thisLine.length)
      socket.emit('line', thisLine)
    }
  })

  socket.on('end', () => {
    if (currentData.length) socket.emit('line', currentData)
    currentData = ''
  })
}

class LineSocket extends net.Socket {
  constructor(options) {
    super(options)
    addLineProcessor(this)
  }
}

const api = { LineSocket, addLineProcessor }

export default api
export { LineSocket, addLineProcessor }
