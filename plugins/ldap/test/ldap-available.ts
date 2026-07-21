import net from 'node:net'

function canConnect() {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: '127.0.0.1', port: 3389 })
    const done = (available) => {
      socket.destroy()
      resolve(available)
    }
    socket.setTimeout(200, () => done(false))
    socket.once('connect', () => done(true))
    socket.once('error', () => done(false))
  })
}

export const ldapAvailable = await canConnect()
