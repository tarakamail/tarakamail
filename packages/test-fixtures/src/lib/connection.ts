import config from "@tarakamail/config"
import constants from "@tarakamail/core/constants"
import ipaddr from "ipaddr.js"
import Notes from "@tarakamail/core/notes"
import ResultStore from "@tarakamail/core/results"
import utils from "@tarakamail/core/utils"
import logger from "./logger"
import transaction from "./transaction"
import { fileURLToPath } from 'node:url'
const api = {}
const moduleDir = fileURLToPath(new URL('.', import.meta.url))

const states = constants.connection.state

class Connection {
  constructor(client, server, cfg) {
    this.client = client
    this.server = server
    this.cfg = cfg

    this.local = {
      ip: null,
      port: null,
      host: 'haraka-test.example.com',
      info: 'Haraka',
    }
    this.remote = {
      ip: '127.0.0.1',
      port: null,
      host: null,
      info: null,
      closed: false,
      isPrivate: false,
      isLocal: false,
    }
    this.hello = {
      host: null,
      verb: null,
    }
    this.tls = {
      enabled: false,
      advertised: false,
      verified: false,
      cipher: {},
    }
    this.proxy = {
      allowed: false,
      ip: null,
      type: null,
      timer: null,
    }
    this.set('tls', 'enabled', !!server.hasTls)

    this.currentData = null
    this.currentLine = null
    this.state = states.PAUSE
    this.encoding = 'utf8'
    this.prevState = null
    this.loopCode = null
    this.loopMsg = null
    this.uuid = utils.uuid()
    this.notes = new Notes()
    this.notes.tls = {}
    this.transaction = null
    this.tranCount = 0
    this.capabilities = null
    this.ehloHelloMessage = 'Haraka Test is at your service.'
    this.connectionCloseMessage = 'closing test connection.'
    this.bannerIncludesUuid = true
    this.denyIncludesUuid = true
    this.earlyTalker = false
    this.pipelining = false
    this._relaying = false
    this.esmtp = false
    this.lastResponse = null
    this.hooksToRun = []
    this.startTime = Date.now()
    this.lastReject = ''
    this.maxBytes = 0
    this.maxMimeParts = 1000
    this.totalbytes = 0
    this.rcptCount = {
      accept: 0,
      tempfail: 0,
      reject: 0,
    }
    this.msgCount = {
      accept: 0,
      tempfail: 0,
      reject: 0,
    }
    this.maxLineLength = 512
    this.maxDataLineLength = 992
    this.results = new ResultStore(this)
    this.errors = 0
    this.lastRcptMsg = null
    this.hook = null
    if (this.cfg.headers.showVersion) {
      this.local.info += `/${utils.getVersion(moduleDir)}`
    }

    logger.addLogMethods(this, 'mock-connection')
    Connection.setupClient(this)
  }

  static setupClient(self) {
    if (Object.keys(self.client).length === 0) return
    const ip = self.client.remoteAddress
    if (!ip) {
      self.logdebug('setupClient got no IP address for this connection!')
      self.client.destroy()
      return
    }

    const localAddr = (typeof self.server.address === 'function' && self.server.address()) || {
      address: '127.0.0.1',
      port: 25,
    }
    self.set('local', 'ip', ipaddr.process(self.client.localAddress || localAddr.address).toString())
    self.set('local', 'port', self.client.localPort || localAddr.port)
    self.results.add({ name: 'local' }, self.local)

    self.set('remote', 'ip', ipaddr.process(ip).toString())
    self.set('remote', 'port', self.client.remotePort)
    self.results.add({ name: 'remote' }, self.remote)

    self.lognotice('connect', {
      ip: self.remote.ip,
      port: self.remote.port,
      localIp: self.local.ip,
      localPort: self.local.port,
    })

    if (!self.client.on) return

    const logData = { ip: self.remote.ip }
    if (self.remote.host) logData.host = self.remote.host

    self.client.on('end', () => {
      if (self.state >= states.DISCONNECTING) return
      self.remote.closed = true
      self.loginfo('client half closed connection', logData)
      self.fail()
    })

    self.client.on('close', () => {
      if (self.state >= states.DISCONNECTING) return
      self.remote.closed = true
      self.loginfo('client dropped connection', logData)
      self.fail()
    })

    self.client.on('error', (err) => {
      if (self.state >= states.DISCONNECTING) return
      self.loginfo(`client connection error: ${err}`, logData)
      self.fail()
    })

    self.client.on('timeout', () => {
      // FIN has sent, when timeout just destroy socket
      if (self.state >= states.DISCONNECTED) {
        self.client.destroy()
        self.loginfo(`timeout, destroy socket (state:${self.state})`)
        return
      }
      if (self.state >= states.DISCONNECTING) return
      self.respond(421, 'timeout', () => {
        self.fail('client connection timed out', logData)
      })
    })

    self.client.on('data', (data) => {
      self.processData(data)
    })

    // plugins.run_hooks('connect_init', self)
  }

  setTLS(obj) {
    this.set('hello', 'host', undefined)
    this.set('tls', 'enabled', true)
    for (const t of ['cipher', 'verified', 'verifyError', 'peerCertificate']) {
      if (obj[t] === undefined) continue
      this.set('tls', t, obj[t])
    }
  }

  set(propStr, val) {
    if (arguments.length === 3) {
      propStr = `${arguments[0]}.${arguments[1]}`
      val = arguments[2]
    }

    const pathParts = propStr.split('.')
    let loc = this
    for (let i = 0; i < pathParts.length; i++) {
      const part = pathParts[i]
      if (part === '__proto__' || part === 'constructor') continue

      // while another part remains
      if (i < pathParts.length - 1) {
        if (loc[part] === undefined) loc[part] = {} // initialize
        loc = loc[part] // descend
        continue
      }

      // last part, so assign the value
      loc[part] = val
    }
  }

  get(propStr) {
    return propStr.split('.').reduce((prev, curr) => {
      return prev ? prev[curr] : undefined
    }, this)
  }

  set relaying(val) {
    if (this.transaction) {
      this.transaction._relaying = val
    } else {
      this._relaying = val
    }
  }

  get relaying() {
    if (this.transaction && '_relaying' in this.transaction) return this.transaction._relaying
    return this._relaying
  }

  authResults() {}

  respond(code, msg, func) {
    // Haraka's real respond() does not require a callback; several
    // responders (e.g. the mail_respond accept path) call it with none.
    if (typeof func === 'function') return func()
  }

  initTransaction(done) {
    this.transaction = new transaction.createTransaction(null, this.cfg)
    this.transaction.results = new ResultStore(this)
    if (done) done()
  }

  resetTransaction(done) {
    if (this.transaction && this.transaction.resetting === false) {
      this.transaction.resetting = true
    } else {
      this.transaction = null
    }
    if (done) done()
  }

  // SMTP State Machine Methods
  pause() {
    if (this.state >= states.DISCONNECTING) return
    if (this.client && this.client.pause) this.client.pause()
    if (this.state !== states.pauseData) this.prevState = this.state
    this.state = states.pauseData
  }

  resume() {
    if (this.state >= states.DISCONNECTING) return
    if (this.client && this.client.resume) this.client.resume()
    if (this.prevState && this.state === states.pauseData) {
      this.state = this.prevState
    }
    this.prevState = null
    setImmediate(() => this._processData())
  }

  processData(data) {
    if (!this.currentData || !this.currentData.length) {
      this.currentData = data
    } else {
      // Data left over in buffer
      const buf = Buffer.concat([this.currentData, data], this.currentData.length + data.length)
      this.currentData = buf
    }
    this._processData()
  }

  _processData() {
    // Prevent processing if disconnecting or paused
    if (this.state >= states.DISCONNECTING) return
    if (this.state === states.pauseData) return

    // Simple line processor: split on \n and emit 'line' events
    if (!this.currentData) return

    const lines = this.currentData.toString().split('\n')
    if (lines[lines.length - 1] !== '') {
      // Last element is incomplete line, keep in buffer
      this.currentData = Buffer.from(lines.pop() || '')
    } else {
      // All complete lines, clear buffer
      this.currentData = null
    }

    for (const line of lines) {
      if (line !== '') {
        this.processLine(`${line}\n`)
      }
    }
  }

  processLine(line) {
    if (this.state >= states.DISCONNECTING) return
    this.currentLine = line
    // Stub: plugins/tests can override this or listen to 'line' events
  }

  disconnect() {
    if (this.state >= states.DISCONNECTING) return
    this.state = states.DISCONNECTING
    if (this.transaction) {
      this.transaction = null
    }
    if (this.client && this.client.destroy) {
      this.client.destroy()
    }
    this.loginfo('disconnect')
  }

  getCapabilities() {
    const capabilities = ['PIPELINING', '8BITMIME', `SIZE ${this.cfg?.main?.maxBytes || 0}`]
    if (this.cfg?.main?.smtputf8) {
      capabilities.push('SMTPUTF8')
    }
    return capabilities
  }

  // Hook Responder Methods
  mailRespond(retval, msg) {
    if (!this.transaction) {
      this.logerror('mail_respond found no transaction!')
      return
    }
    const sender = this.transaction.mailFrom
    const dmsg = `sender ${sender.format()}`

    const storeResults = (action) => {
      let addr = sender.format()
      if (addr.length > 2) {
        addr = addr.slice(1, -1) // trim off < >
      }
      if (this.transaction.results) {
        this.transaction.results.add(
          { name: 'mail_from' },
          {
            action,
            address: addr,
          },
        )
      }
    }

    switch (retval) {
      case 'deny':
        this.respond(550, msg || `${dmsg} denied`, () => {
          storeResults('reject')
          this.resetTransaction()
        })
        break
      case 'denydisconnect':
        this.respond(550, msg || `${dmsg} denied`, () => {
          storeResults('reject')
          this.disconnect()
        })
        break
      case 'denysoft':
        this.respond(450, msg || `${dmsg} denied`, () => {
          storeResults('tempfail')
          this.resetTransaction()
        })
        break
      case 'denysoftdisconnect':
        this.respond(450, msg || `${dmsg} denied`, () => {
          storeResults('tempfail')
          this.disconnect()
        })
        break
      default:
        storeResults('accept')
        this.respond(250, msg || `${dmsg} OK`)
    }
  }

  rcptIncr(rcpt, action, msg) {
    this.transaction.rcptCount[action]++
    this.rcptCount[action]++

    const addr = rcpt.format()
    const recipient = {
      address: addr.slice(1, -1),
      action,
    }

    if (msg && action !== 'accept') {
      recipient.msg = msg
    }

    if (this.transaction.results) {
      this.transaction.results.push({ name: 'rcpt_to' }, { recipient })
    }
  }

  rcptOkRespond(retval, msg) {
    if (!this.transaction) {
      this.logerror('rcpt_ok_respond found no transaction')
      return
    }
    if (!msg) msg = this.lastRcptMsg
    const rcpt = this.transaction.rcptTo[this.transaction.rcptTo.length - 1]
    const dmsg = `recipient ${rcpt.format()}`

    switch (retval) {
      case 'deny':
        this.respond(550, msg || `${dmsg} denied`, () => {
          this.rcptIncr(rcpt, 'reject', msg, retval)
          this.transaction.rcptTo.pop()
        })
        break
      case 'denydisconnect':
        this.respond(550, msg || `${dmsg} denied`, () => {
          this.rcptIncr(rcpt, 'reject', msg, retval)
          this.disconnect()
        })
        break
      case 'denysoft':
        this.respond(450, msg || `${dmsg} denied`, () => {
          this.rcptIncr(rcpt, 'tempfail', msg, retval)
          this.transaction.rcptTo.pop()
        })
        break
      case 'denysoftdisconnect':
        this.respond(450, msg || `${dmsg} denied`, () => {
          this.rcptIncr(rcpt, 'tempfail', msg, retval)
          this.disconnect()
        })
        break
      default:
        this.respond(250, msg || `${dmsg} OK`, () => {
          this.rcptIncr(rcpt, 'accept', msg, retval)
        })
    }
  }

  rcptRespond(retval, msg) {
    if (!this.transaction) {
      this.logerror('rcpt_respond found no transaction')
      return
    }
    const rcpt = this.transaction.rcptTo[this.transaction.rcptTo.length - 1]
    const dmsg = `recipient ${rcpt.format()}`
    const rejMsg = `I cannot deliver mail for ${rcpt.format()}`

    switch (retval) {
      case 'deny':
        this.respond(550, msg || `${dmsg} denied`, () => {
          this.rcptIncr(rcpt, 'reject', msg, retval)
          this.transaction.rcptTo.pop()
        })
        break
      case 'denydisconnect':
        this.respond(550, msg || `${dmsg} denied`, () => {
          this.rcptIncr(rcpt, 'reject', msg, retval)
          this.disconnect()
        })
        break
      case 'denysoft':
        this.respond(450, msg || `${dmsg} denied`, () => {
          this.rcptIncr(rcpt, 'tempfail', msg, retval)
          this.transaction.rcptTo.pop()
        })
        break
      case 'denysoftdisconnect':
        this.respond(450, msg || `${dmsg} denied`, () => {
          this.rcptIncr(rcpt, 'tempfail', msg, retval)
          this.disconnect()
        })
        break
      case 'ok':
        this.lastRcptMsg = msg
        break
      default:
        this.respond(550, rejMsg, () => {
          this.rcptIncr(rcpt, 'reject', rejMsg, retval)
          this.transaction.rcptTo.pop()
        })
    }
  }

  dataRespond(retval, msg) {
    let cont = 0
    switch (retval) {
      case 'deny':
        this.respond(554, msg || 'Message denied', () => {
          this.resetTransaction()
        })
        break
      case 'denydisconnect':
        this.respond(554, msg || 'Message denied', () => {
          this.disconnect()
        })
        break
      case 'denysoft':
        this.respond(451, msg || 'Message denied', () => {
          this.resetTransaction()
        })
        break
      case 'denysoftdisconnect':
        this.respond(451, msg || 'Message denied', () => {
          this.disconnect()
        })
        break
      default:
        cont = 1
    }
    if (!cont) return

    // Accept the message for data
    this.respond(354, 'go ahead, make my day', () => {
      this.state = states.DATA
      if (this.transaction) {
        this.transaction.dataBytes = 0
      }
    })
  }
}

api.Connection = Connection

api.createConnection = function (client = {}, server = {}, cfg = {}) {
  if (!cfg || Object.keys(cfg).length === 0) {
    cfg = config.get('smtp.ini', {
      booleans: ['+main.smtputf8', '+headers.add_received', '+headers.clean_auth_results'],
    })
  }
  return new Connection(client, server, cfg)
}

export default api
export { Connection }
export const createConnection = api.createConnection
