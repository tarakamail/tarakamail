import * as fs from "node:fs"
import * as fsp from "node:fs/promises"
import * as path from "node:path"
import { fileURLToPath } from 'node:url'
import { createWatchRegistry } from "./watch"
import binaryReader from './readers/binary'
import flatReader from './readers/flat'
import iniReader from './readers/ini'
import jsReader from './readers/js'
import structuredReader from './readers/structured'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)


const moduleDir = fileURLToPath(new URL('.', import.meta.url))
const packageRoot = path.resolve(moduleDir, '..', '..')
const defaultConfigDirCandidates = [path.join(packageRoot, 'config'), packageRoot]

export class Reader {
  constructor(options = {}) {
    this.watchFiles = options.watch ?? true
    this.cacheEnabled = options.cache ?? true
    this.allowJsFallback = options.allowJsFallback ?? false
    this.jsContext = options.jsContext
    this.explicitConfigDir = options.configDir ? path.resolve(options.configDir) : undefined
    this.configDirCandidates = options.configDir
      ? [path.resolve(options.configDir)]
      : [...defaultConfigDirCandidates]
    this.watch = options.watchRegistry ?? createWatchRegistry({ scheduler: options.scheduler })
    this._configCache = {}
    this._readArgs = {}
    this._overrides = {}
    this._loadErrors = {}

    this.getPathToConfigDir()
  }

  getPathToConfigDir() {
    if (this.explicitConfigDir) {
      this.configPath = this.explicitConfigDir
      return
    }
    for (const candidate of this.configDirCandidates) {
      try {
        const stat = fs.statSync(candidate)
        if (stat?.isDirectory()) {
          this.configPath = candidate
          return
        }
      } catch (ignore) {
        // console.error(ignore.message)
      }
    }
  }

  getType(fileName) {
    const ext = path.extname(fileName).substring(1).toLowerCase()
    switch (ext) {
      case 'hjson':
      case 'json':
      case 'yaml':
      case 'js':
      case 'ini':
      case 'list':
      case 'data':
        return ext
      case 'yml':
        return 'yaml'
      case 'pem':
      case 'bin':
      case 'binary':
        return 'binary'
      default:
        return 'value'
    }
  }

  getCacheKey(name, options) {
    // Ignore options etc. if this is an overridden value
    if (this._overrides[name]) return name

    if (options) {
      // ordering of objects isn't guaranteed to be consistent, but typically is.
      return name + JSON.stringify(options)
    }

    if (this._readArgs[name] && this._readArgs[name].options) {
      return name + JSON.stringify(this._readArgs[name].options)
    }

    return name
  }

  readConfig(name, type, cb, options) {
    // Store arguments used so we can:
    // 1. re-use them by filename later
    // 2. to know which files we've read, so we can ignore
    //    other files written to the same directory.

    this._readArgs[name] = {
      type,
      cb,
      options,
    }

    // Check cache first
    if (this.cacheEnabled) {
      const cacheKey = this.getCacheKey(name, options)
      // console.log(`\tcache_key: ${cache_key}`);
      if (this._configCache[cacheKey] !== undefined) {
        // console.log(`\t${name} is cached`);
        return this._configCache[cacheKey]
      }
    }

    // load config file
    const result = this.loadConfig(name, type, options)
    if (!this.watchFiles) return result

    switch (process.platform) {
      // these platforms allow us to notice when files are created.
      case 'win32':
      case 'win64':
      case 'linux':
        this.watch.dir(this, path.dirname(name))
        break
      default:
        // All other operating systems
        this.watch.file(this, name, type, cb, options)
    }

    return result
  }

  stopWatching(target) {
    this.watch.close(this, target)
  }

  async readDir(name, opts = {}) {
    this._readArgs[name] = { opts }

    const contents = []
    const dirs = []

    const stat = await fsp.stat(name)
    if (stat.isDirectory()) dirs.push(name)

    for (const dir of dirs) {
      for (const entry of await fsp.readdir(dir)) {
        const entryPath = path.join(dir, entry)
        const stat = await fsp.stat(entryPath)
        if (stat.isDirectory()) dirs.push(entryPath) // recursion
        if (stat.isFile()) {
          const type = opts.type ?? this.getType(entry)
          contents.push({
            path: entryPath,
            data: this.loadConfig(entryPath, type, opts),
          })
        }
      }
    }

    if (opts.watchCb) this.watch.dir2(this, name)
    return contents
  }

  getFiletypeReader(type) {
    switch (type) {
      case 'binary':
        return binaryReader
      case 'list':
      case 'value':
      case 'data':
      case 'flat':
      case '':
        return flatReader
      case 'ini':
        return iniReader
      case 'js':
        return jsReader
      case 'json':
      case 'hjson':
      case 'yaml':
        return structuredReader
    }
    throw new Error(`unsupported config reader type: ${type}`)
  }

  // When `name` doesn't exist on disk, apply fallbacks:
  //   *.h?json        -> *.yaml   (yaml is friendlier to hand-write)
  //   <name>          -> <name>.js (lets a .js module supply config,
  //                                 e.g. from process.env -- issue #39;
  //                                 requires HARAKA_JS_CONFIG=1 env var)
  // Returns { name, type }; `missing` is true when nothing exists.
  // Used by both load_config() and last_load_error() so their cache keys
  // can never drift apart.
  _resolveMissing(name, type) {
    if (fs.existsSync(name)) return { name, type, missing: false }

    if (/\.h?json$/.test(name)) {
      const yamlName = name.replace(/\.h?json$/, '.yaml')
      if (fs.existsSync(yamlName)) return { name: yamlName, type: 'yaml', missing: false }
      return { name, type, missing: true }
    }

    if (!/\.js$/.test(name) && this.allowJsFallback) {
      const jsName = `${name}.js`
      if (fs.existsSync(jsName)) return { name: jsName, type: 'js', missing: false }
    }

    return { name, type, missing: true }
  }

  loadConfig(name, type, options) {
    let result

    if (!type) type = this.getType(name)

    // Key the cache/errors by the *requested* name+options, not the
    // post-fallback file. read_config(), last_load_error(), and the file
    // watcher all use the requested name, so they must agree on the slot.
    const cacheKey = this.getCacheKey(name, options)

    const resolved = this._resolveMissing(name, type)
    const cfrType = this.getFiletypeReader(resolved.type)
    if (resolved.missing) return cfrType.empty(options, resolved.type)
    name = resolved.name
    type = resolved.type

    try {
      switch (type) {
        case 'ini':
          result = cfrType.load(name, options)
          break
        case 'hjson':
        case 'json':
        case 'yaml':
          result = cfrType.load(name, type)
          this.processFileOverrides(name, options, result, cacheKey)
          break
        case 'js':
          result = cfrType.load(name, this.jsContext)
          break
        // case 'binary':
        default:
          result = cfrType.load(name, type, options)
      }
      this._configCache[cacheKey] = result
      delete this._loadErrors[cacheKey]
    } catch (err) {
      // Record the failure so reload paths can tell a successful reload
      // apart from a fall-back to the previously cached value, instead of
      // silently pretending the new config was applied.
      console.error(err.message)
      this._loadErrors[cacheKey] = err
      if (this._configCache[cacheKey]) {
        return this._configCache[cacheKey]
      }
      return cfrType.empty(options, type)
    }
    return result
  }

  // The error from the most recent failed load of this config, or
  // undefined if the last load succeeded.
  lastLoadError(name, type, options) {
    // Same slot as load_config: keyed by the requested name+options.
    return this._loadErrors[this.getCacheKey(name, options)]
  }

  processFileOverrides(name, options, result, cacheKey) {
    // We might be re-loading this file:
    //     * build a list of cached overrides
    //     * remove them and add them back
    const cp = this.configPath
    if (!cacheKey) cacheKey = this.getCacheKey(name, options)

    if (this._configCache[cacheKey]) {
      for (const ck in this._configCache[cacheKey]) {
        if (ck.substr(0, 1) === '!') delete this._configCache[path.join(cp, ck.substr(1))]
      }
    }

    // Allow JSON files to create or overwrite other config file data
    // by prefixing the outer variable name with ! e.g. !smtp.ini
    for (const key in result) {
      if (key.substr(0, 1) !== '!') continue
      const fn = key.substr(1)
      // Overwrite the config cache for this filename
      console.log(`Overriding file ${fn} with config from ${name}`)
      const cacheKey = path.join(cp, fn)
      this._overrides[cacheKey] = true
      this._configCache[cacheKey] = result[key]
    }
  }

  close() {
    this.watch.closeAll()
  }
}

export const createReader = (options) => new Reader(options)

const api = createReader()

export default api
