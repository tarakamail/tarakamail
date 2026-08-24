import { types } from "node:util"
import config from "@tarakamail/config"
import * as path from "node:path"
import { fileURLToPath } from 'node:url'

const moduleDir = fileURLToPath(new URL('.', import.meta.url))
const packageConfig = config.moduleConfig(path.resolve(moduleDir, '..', '..'))

// see docs in docs/Results.md
const unsafeKeys = new Set(['__proto__', 'constructor', 'prototype'])
const appendLists = ['msg', 'pass', 'fail', 'skip', 'err']
const overwriteLists = ['hide', 'order']
const logOpts = ['emit', 'human', 'humanHtml']
const allOpts = [...appendLists, ...overwriteLists, ...logOpts]
let cfg

// camelCase applies to KEY NAMES the codebase owns (its own schema). It must
// never be applied to VALUES: pass/fail/msg labels, SpamAssassin rule names,
// rspamd flags and other wire data flow through here verbatim.
const camelCase = (value) => {
  if (typeof value !== 'string') return value
  const leadingUnderscores = value.match(/^_+/)?.[0] ?? ''
  return (
    leadingUnderscores +
    value
      .slice(leadingUnderscores.length)
      .replace(/_+([A-Za-z0-9])/g, (_match, character) => character.toUpperCase())
  )
}

class ResultStore {
  constructor(conn) {
    this.conn = conn
    this.store = Object.create(null)
    cfg = packageConfig.get('results.ini', {
      booleans: ['+main.redis_publish'],
    })
  }

  has(plugin, list, search) {
    const name = this.resolvePluginName(plugin)
    const result = this.store[name]
    if (!result) return false

    const stored = result[camelCase(list)]

    if (typeof stored === 'string') return this._hasString(stored, search)
    if (Array.isArray(stored)) return this._hasArray(stored, search)
    if (typeof stored === 'boolean' || typeof stored === 'number') {
      return stored === search
    }

    return false
  }

  _hasString(msg, search) {
    // search values are caller data, compared verbatim
    if (typeof search === 'string') return search === msg
    if (search instanceof RegExp) return search.test(msg)
    return false
  }

  _hasArray(msg, search) {
    for (const item of msg) {
      switch (typeof search) {
        case 'string':
          if (search === item) return true
          break
        case 'number':
        case 'boolean':
          if (search === item) return true
          break
        case 'object':
          if (search instanceof RegExp && search.test(item)) return true
          break
      }
    }
    return false
  }

  redisPublish(name, obj) {
    if (!cfg.main.redisPublish) return
    if (!this.conn.server?.notes?.redis) return

    const channel = `result-${this.conn.transaction?.uuid ?? this.conn.uuid}`
    this.conn.server.notes.redis
      .publish(channel, JSON.stringify({ plugin: name, result: obj }))
      .catch((err) => {
        const msg = err?.message ?? String(err)
        this.conn.logerror('results', `redis publish failed: ${msg}`)
      })
  }

  add(plugin, obj) {
    const name = this.resolvePluginName(plugin)
    const result = this._getOrCreate(name)

    this.redisPublish(name, obj)
    this._mergeAppends(result, obj)
    this._mergeOverwrites(result, obj)
    this._mergeArbitrary(result, obj)

    return this._log(plugin, result, obj)
  }

  _getOrCreate(name) {
    let result = this.store[name]
    if (!result) {
      result = defaultResult()
      this.store[name] = result
    }
    return result
  }

  _unpackErr(val) {
    if (Array.isArray(val)) {
      return val.map((e) => (types.isNativeError(e) ? e.message : e))
    }
    if (types.isNativeError(val)) return val.message
    return val
  }

  _mergeAppends(result, obj) {
    for (const key of appendLists) {
      if (!Object.hasOwn(obj, key)) continue
      let val = obj[key]
      if (val === undefined) continue
      if (key === 'err') val = this._unpackErr(val)
      // append values are data labels (e.g. 'bare_key', 'BAYES_99'): verbatim
      result[key] = this._appendToArray(result[key], val)
    }
  }

  _mergeOverwrites(result, obj) {
    for (const key of overwriteLists) {
      if (!Object.hasOwn(obj, key)) continue
      if (obj[key] === undefined) continue
      result[key] = obj[key]
    }
  }

  _mergeArbitrary(result, obj) {
    for (const [rawKey, rawVal] of Object.entries(obj)) {
      // keys are our schema → camelCase; values are data → verbatim
      const key = rawKey.startsWith('_') ? rawKey : camelCase(rawKey)
      if (allOpts.includes(key)) continue
      if (unsafeKeys.has(key)) continue
      if (rawVal === undefined) continue
      result[key] = rawVal
    }
  }

  _appendToArray(array, item) {
    if (Array.isArray(item)) return array.concat(item)
    array.push(item)
    return array
  }

  incr(plugin, obj) {
    const name = this.resolvePluginName(plugin)
    const result = this._getOrCreate(name)

    const pub = {}

    for (const [rawKey, raw] of Object.entries(obj)) {
      const key = camelCase(rawKey)
      if (unsafeKeys.has(key)) continue
      const val = parseFloat(raw) || 0
      if (isNaN(result[key])) result[key] = 0
      result[key] = parseFloat(result[key]) + val
      pub[key] = result[key]
    }

    this.redisPublish(name, pub)
  }

  push(plugin, obj) {
    const name = this.resolvePluginName(plugin)
    const result = this._getOrCreate(name)

    this.redisPublish(name, obj)

    for (const [rawKey, rawVal] of Object.entries(obj)) {
      // keys are our schema → camelCase; values are data → verbatim
      const key = camelCase(rawKey)
      if (unsafeKeys.has(key)) continue
      if (!result[key]) result[key] = []
      result[key] = this._appendToArray(result[key], rawVal)
    }

    return this._log(plugin, result, obj)
  }

  collate(plugin) {
    const name = this.resolvePluginName(plugin)
    const result = this.store[name]
    if (!result) return
    return this.privateCollate(result, name).join(', ')
  }

  get(pluginOrName) {
    return this.store[this.resolvePluginName(pluginOrName)]
  }

  resolvePluginName(thing) {
    // plugin names are runtime IDs from config/plugins (e.g. 'auth/auth_base',
    // 'queue/smtp_forward', 'helo.checks'): store and look them up verbatim so
    // results.ini sections and pubsub plugin fields keep matching.
    if (typeof thing === 'string') return thing
    if (typeof thing === 'object' && thing?.name) return thing.name
    return
  }

  getAll() {
    return this.store
  }

  privateCollate(result, name) {
    const r = []

    const order = this._getOrder(cfg[name])
    const hide = this._getHide(cfg[name])

    // anything not predefined in the result was purposeful, show it first
    for (const key in result) {
      if (!this._preDefined(key, result[key], hide)) continue
      r.push(`${key}: ${result[key]}`)
    }

    // and then supporting information
    let array = appendLists // default
    if (order.length) array = order // config file
    if (result.order?.length) array = result.order // caller

    for (const key of array) {
      if (!result[key]) continue
      if (!result[key].length) continue
      if (hide.length && hide.includes(key)) continue
      r.push(`${key}:${result[key].join(', ')}`)
    }

    return r
  }

  _preDefined(key, res, hide) {
    if (key[0] === '_') return false
    if (allOpts.includes(key)) return false
    if (hide.length && hide.includes(key)) return false
    if (Array.isArray(res)) return res.length > 0
    if (typeof res === 'object') return false
    return true
  }

  _getOrder(c) {
    if (!c?.order) return []
    return c.order.trim().split(/[,; ]+/)
  }

  _getHide(c) {
    if (!c?.hide) return []
    return c.hide.trim().split(/[,; ]+/)
  }

  _log(plugin, result, obj) {
    const name = this.resolvePluginName(plugin)

    // collate results
    result.human = obj.human
    if (!result.human) {
      const r = this.privateCollate(result, name)
      result.human = r.join(', ')
      result.humanHtml = r.join(', \t ')
    }

    // logging results
    if (obj.emit) this.conn.loginfo(plugin, result.human) // by request
    if (obj.err) {
      const errMsg = types.isNativeError(obj.err) ? obj.err.message : obj.err
      this.conn.logerror(plugin, errMsg)
    }
    if (!obj.emit && !obj.err) {
      // by config
      const pic = cfg[name]
      if (pic?.debug) this.conn.logdebug(plugin, result.human)
    }
    return result.human
  }
}

function defaultResult() {
  return { pass: [], fail: [], msg: [], err: [], skip: [] }
}

const api = ResultStore

export default api
