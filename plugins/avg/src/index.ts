import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'

import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'

import netUtils from '@tarakamail/core/net'
// avg - AVG virus scanner



const smtpRegexp = /^(\d{3})([ -])(.*)/

function register() {
  this.loadAvgIni()
}

function loadAvgIni() {
  this.cfg = this.config.get(
    'avg.ini',
    {
      booleans: ['+defer.timeout', '+defer.error'],
    },
    () => {
      this.loadAvgIni()
    },
  )
}

function getTmpFile(transaction) {
  const tmpdir = this.cfg.main.tmpdir || '/tmp'
  return path.join(tmpdir, `${transaction.uuid}.tmp`)
}

function hookDataPost(next, connection) {
  if (!connection?.transaction) return next()

  const plugin = this
  const tmpfile = plugin.getTmpFile(connection.transaction)
  const ws = fs.createWriteStream(tmpfile)

  ws.once('error', (err) => {
    connection.results.add(plugin, {
      err: `Error writing temporary file: ${err.message}`,
    })
    if (!plugin.cfg.defer.error) return next()
    return next(DENYSOFT, 'Virus scanner error (AVG)')
  })

  ws.once('close', () => {
    const startTime = Date.now()
    const socket = new net.Socket()
    netUtils.addLineProcessor(socket)
    socket.setTimeout((plugin.cfg.main.connectTimeout || 10) * 1000)
    let connected = false
    let command = 'connect'
    let response = []

    function doNext(code, msg) {
      fs.unlink(tmpfile, () => {})
      return next(code, msg)
    }

    socket.sendCommand = function (cmd, data) {
      const line = cmd + (data ? ` ${data}` : '')
      connection.logprotocol(plugin, `> ${line}`)
      this.write(`${line}\r\n`)
      command = cmd.toLowerCase()
      response = []
    }

    socket.on('timeout', () => {
      const msg = `${connected ? 'connection' : 'session'} timed out`
      connection.results.add(plugin, { err: msg })
      if (!plugin.cfg.defer.timeout) return doNext()
      return doNext(DENYSOFT, 'Virus scanner timeout (AVG)')
    })

    socket.on('error', (err) => {
      connection.results.add(plugin, { err: err.message })
      if (!plugin.cfg.defer.error) return doNext()
      return doNext(DENYSOFT, 'Virus scanner error (AVG)')
    })

    socket.on('connect', function () {
      connected = true
      this.setTimeout((plugin.cfg.main.sessionTimeout || 30) * 1000)
    })

    socket.on('line', (line) => {
      const matches = smtpRegexp.exec(line)
      connection.logprotocol(plugin, `< ${line}`)
      if (!matches) {
        connection.results.add(plugin, {
          err: `Unrecognized response: ${line}`,
        })
        socket.end()
        if (!plugin.cfg.defer.error) return doNext()
        return doNext(DENYSOFT, 'Virus scanner error (AVG)')
      }

      const code = matches[1]
      const cont = matches[2]
      const rest = matches[3]
      response.push(rest)
      if (cont !== ' ') return

      switch (command) {
        case 'connect':
          if (code !== '220') {
            // Error
            connection.results.add(plugin, {
              err: `Unrecognized response: ${line}`,
            })
            if (!plugin.cfg.defer.timeout) return doNext()
            return doNext(DENYSOFT, 'Virus scanner error (AVG)')
          } else {
            socket.sendCommand('SCAN', tmpfile)
          }
          break
        case 'scan': {
          const elapsed = Date.now() - startTime
          connection.loginfo(plugin, {
            time: `${elapsed}ms`,
            code,
            response: `"${response.join(' ')}"`,
          })
          // Check code
          switch (code) {
            case '200': // 200 ok
              // Message did not contain a virus
              connection.results.add(plugin, { pass: 'clean' })
              socket.sendCommand('QUIT')
              return doNext()
            case '403':
              // File 'eicar.com', 'Virus identified EICAR_Test'
              connection.results.add(plugin, {
                fail: response.join(' '),
              })
              socket.sendCommand('QUIT')
              return doNext(DENY, response.join(' '))
            default:
              // Any other result is an error
              connection.results.add(plugin, {
                err: `Bad response: ${response.join(' ')}`,
              })
          }
          socket.sendCommand('QUIT')
          if (!plugin.cfg.defer.error) return doNext()
          return doNext(DENYSOFT, 'Virus scanner error (AVG)')
        }
        case 'quit':
          socket.end()
          break
        default:
          throw new Error(`Unknown command: ${command}`)
      }
    })
    socket.connect(plugin.cfg.main.port || 54322, plugin.cfg.main.host)
  })

  connection.transaction.messageStream.pipe(ws)
}

export { getTmpFile, hookDataPost, loadAvgIni, register }

const plugin = { getTmpFile, hookDataPost, loadAvgIni, register }
export default plugin
