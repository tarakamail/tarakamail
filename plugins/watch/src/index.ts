import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'

const moduleDir = fileURLToPath(new URL('.', import.meta.url))
import { fileURLToPath } from 'node:url'

import path from 'node:path'
import * as redis from 'redis'
import WebSocket from 'ws'

import display from './plugins'



// Background classes a "bad" verdict can carry, least → most severe.
// Keys are CSS class names (display values), kept verbatim.
const severityRank = {
  bg_lred: 1,
  bg_red: 2,
  bg_dred: 3,
}

// Default sticky cells when [sticky]cells is absent from watch.ini.
const stickyCells = new Set(['uribl', 'helo.checks'])

const baseUuid = (uuid) => uuid.replace(/\.\d+$/, '')

// Floor each sticky cell to the worst severity seen on this connection, so a
// later/weaker transaction result can't visually downgrade an earlier verdict.
// State lives on the plugin instance (base uuid → cell → class) and is cleared
// on disconnect.
function stickSeverity(plugin, uuid, cells) {
  const store = (plugin.stickySeverity ??= new Map())
  const base = baseUuid(uuid)
  for (const name of plugin.stickyCells ?? stickyCells) {
    const cell = cells[name]
    if (!cell?.classy) continue

    let worst = store.get(base)
    const prev = worst?.get(name)
    const rank = severityRank[cell.classy]

    if (!rank) {
      if (prev) cell.classy = prev // unranked class: inherit prior worst
      continue
    }
    if (!prev || rank >= severityRank[prev]) {
      if (!worst) store.set(base, (worst = new Map()))
      worst.set(name, cell.classy)
    } else {
      cell.classy = prev
    }
  }
}

function register() {
  this.wss = { broadcast() {} }
  this.watchers = 0
  this.redisModule ??= redis
  this.inherits('@tarakamail/plugin-redis')

  this.loadWatchIni()

  this.registerHook('init_master', 'redis_subscribe_all_results')
  this.registerHook('init_child', 'redis_subscribe_all_results')

  this.registerHook('deny', 'w_deny')
  this.registerHook('queue_ok', 'queue_ok')
}

function loadWatchIni() {
  this.cfg = this.config.get(
    'watch.ini',
    {
      booleans: ['-main.sampling'],
    },
    () => {
      this.loadWatchIni()
    },
  )

  if (this.cfg.ignore === undefined) this.cfg.ignore = {}

  const cells = this.cfg.sticky?.cells
  this.stickyCells = cells
    ? new Set(
        String(cells)
          .split(',')
          .map((name) => name.trim())
          .filter(Boolean),
      )
    : stickyCells
}

function hookInitHttp(next, server) {
  server.http.app.use('/watch/wss_conf', (req, res) => {
    // pass config information to the WS client
    const client = { sampling: this.cfg.main.sampling }
    if (this.cfg.wss && this.cfg.wss.url) {
      client.wssUrl = this.cfg.wss.url
    }
    res.end(JSON.stringify(client))
  })

  let htdocs = path.join(moduleDir, 'html')
  if (this.cfg.wss && this.cfg.wss.htdocs) {
    htdocs = this.cfg.wss.htdocs
  }
  server.http.app.use('/watch/', server.http.express.static(htdocs))

  this.loginfo('watch init_http done')
  next()
}

function hookInitWss(next, server) {
  const plugin = this
  plugin.watchers ??= 0
  plugin.loginfo('watch init_wss')

  const wss = (plugin.wss = server.http.wss)

  wss.on('error', (error) => {
    plugin.loginfo(`server error: ${error}`)
  })

  wss.on('connection', (ws) => {
    plugin.watchers++

    wss.broadcast({ watchers: plugin.watchers })

    plugin.logdebug(`wss client connected: ${Object.keys(ws)}`)

    ws.on('error', (error) => {
      plugin.logerror(`client error: ${error}`)
    })

    ws.on('close', (code, message) => {
      plugin.loginfo(`client closed: ${message.toString()} (${code})`)
      plugin.watchers--
    })
  })

  wss.broadcast = function broadcast(data) {
    const msg = JSON.stringify(data)
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(msg)
      }
    }
  }

  plugin.loginfo('watch init_wss done')
  next()
}

function wDeny(next, connection, params) {
  const piCode = params[0]
  const piName = params[2]
  const piHook = params[5]

  if (!connection.uuid) return next() // outbound

  connection.logdebug(this, `watch deny saw: ${piName} deny from ${piHook}`)

  // a deny colors the offending plugin's cell; it does not end the
  // connection, so leave local_port lit until the disconnect result arrives
  const req = {
    uuid: connection.transaction?.uuid ?? connection.uuid,
    remoteHost: display.getRemoteHost(connection),
  }

  const bgClass = piCode === DENYSOFT ? 'bg_dyellow' : 'bg_dred'
  const reportAs = display.getPluginName(piName)
  if (req[reportAs]) req[reportAs].classy = bgClass
  if (!req[reportAs]) req[reportAs] = { classy: bgClass }
  stickSeverity(this, req.uuid, req)

  this.wss.broadcast(req)
  next()
}

function queueOk(next, connection, msg) {
  // required b/c outbound doesn't emit results - 2017-03
  this.wss.broadcast({
    uuid: connection.transaction.uuid,
    queue: {
      classy: 'bg_green',
      title: msg,
    },
  })
  next()
}

// Connection-phase results update connection-level cells (and may emit several
// broadcasts), so they're handled here rather than via the plugin registry. A
// handler returns true when it consumed the result; false falls through to the
// registry's default rendering.
const phaseHandlers = {
  local(uuid, r) {
    if (!r.port) return false
    this.wss.broadcast({ uuid, localPort: { newval: r.port } })
    if (r.port === 465) this.wss.broadcast({ uuid, tls: { classy: 'bg_green' } })
    return true
  },
  remote(uuid, r) {
    if (!r.ip) return false
    this.wss.broadcast(display.formatRemoteHost(uuid, r))
    return true
  },
  helo(uuid, r) {
    if (!r.host) return false
    this.wss.broadcast(display.formatHelo(uuid, r))
    return true
  },
  reset(uuid, r) {
    if (!r.duration) return false
    this.wss.broadcast({ uuid, queue: { newval: r.duration.toFixed(1) } })
    return true
  },
  disconnect(uuid, r) {
    if (!r.duration) return false
    this.stickySeverity?.delete(baseUuid(uuid))
    this.wss.broadcast({
      uuid,
      queue: { newval: r.duration.toFixed(1) },
      localPort: { classy: 'bg_white', title: 'disconnected' },
    })
    return true
  },
  'queue/smtp_forward'(uuid, r) {
    if (r.pass) {
      this.wss.broadcast({ uuid, 'queue/smtp_forward': { classy: 'bg_green' } })
    }
    return true
  },
  outbound(uuid) {
    this.wss.broadcast({ uuid, queue: { classy: 'bg_green' } })
    return true
  },
}

function shutdown() {
  if (this.pubsub?.isOpen) {
    this.pubsub.quit().catch((err) => this.logerror(err.message))
  }
}

async function redisSubscribeAllResults(next) {
  const plugin = this

  if (this.pubsub?.isOpen) return next()

  this.pubsub = (this.redisModule ?? redis).createClient({
    ...this.redisCfg.pubsub,
    socket: {
      ...this.redisCfg.pubsub?.socket,
      // retry indefinitely so a transient network drop never crashes Haraka
      reconnectStrategy: (retries) => Math.min(retries * 100, 5000),
    },
  })
  this.pubsub.on('error', (err) => {
    this.logerror(err.message)
  })

  try {
    await this.pubsub.connect()
  } catch (err) {
    this.logerror(`pubsub connect failed: ${err.message}`)
    this.pubsub = null
    return next()
  }

  try {
    await this.pubsub.pSubscribe('result-*', (message, channel) => {
      const match = /result-([A-F0-9\-.]+)$/.exec(channel) // uuid
      if (!match) {
        plugin.logerror('pattern: result-*')
        return
      }

      const m = JSON.parse(message)

      if (typeof m.result !== 'object') {
        plugin.logerror(`garbage was published on ${channel}: ${m.result}`)
        return
      }

      if (this.cfg.ignore[m.result.ip] !== undefined) return

      const uuid = match[1]

      const phase = phaseHandlers[m.plugin]
      if (phase && phase.call(this, uuid, m.result)) return

      // cross-plugin cells (e.g. karma asn_score -> asn) light up even when the
      // result is dropped for its own cell
      const cells = display.extraCells(m.plugin, m.result)
      if (!display.shouldDrop(m.plugin, m.result)) {
        cells[display.getPluginName(m.plugin)] = display.formatResult(
          m.plugin,
          m.result,
        )
      }
      stickSeverity(this, uuid, cells)

      if (Object.keys(cells).length) this.wss.broadcast({ uuid, ...cells })
    })
    this.logdebug(this, `pSubscribed to result-*`)
  } catch (err) {
    this.logerror(`pubsub pSubscribe failed: ${err.message}`)
  }

  next()
}

// re-exported from the display registry for tests and backward compatibility
let getPluginName = display.getPluginName
let formatAny = display.formatResult
let formatResult = display.formatResult
let formatRecipient = display.formatRecipient
let formatDefault = display.formatDefault
let formatFcrdns = display.formatFcrdns
let formatAsn = display.formatAsn
let formatP0f = display.formatP0f
let formatBounce = display.formatBounce
let formatHelo = display.formatHelo
let formatRemoteHost = display.formatRemoteHost
let formatResults = display.formatResults
let getClass = display.getClass
let getTitle = display.getTitle

export { formatAny, formatAsn, formatBounce, formatDefault, formatFcrdns, formatHelo, formatP0f, formatRecipient, formatRemoteHost, formatResult, formatResults, getClass, getPluginName, getTitle, hookInitHttp, hookInitWss, loadWatchIni, queueOk, redisSubscribeAllResults, register, shutdown, wDeny }

const plugin = { formatAny, formatAsn, formatBounce, formatDefault, formatFcrdns, formatHelo, formatP0f, formatRecipient, formatRemoteHost, formatResult, formatResults, getClass, getPluginName, getTitle, hookInitHttp, hookInitWss, loadWatchIni, queueOk, redisSubscribeAllResults, register, shutdown, wDeny }
export default plugin
