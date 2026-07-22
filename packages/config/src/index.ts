import * as path from "node:path"
import defaultReader, { createReader } from "./lib/reader"

// Resolve a caller-supplied config name against `base`.
// Absolute paths are an explicit, documented opt-in (e.g. /etc/services).
// Relative names must stay inside `base`; a `..` escape is rejected so a
// name can't reach files outside the configured config directory.
function safeResolve(base, name) {
  if (path.isAbsolute(name)) return name
  const resolved = path.resolve(base, name)
  const rel = path.relative(base, resolved)
  if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
    throw new Error(`config name '${name}' escapes the config directory (${base})`)
  }
  return resolved
}

export class Config {
  constructor(options = {}) {
    if (typeof options === 'string') options = { configDir: options }
    this.reader =
      options.reader ??
      createReader({
        configDir: options.configDir,
        cache: options.cache,
        watch: options.watch,
        allowJsFallback: options.allowJsFallback,
        jsContext: options.jsContext,
        scheduler: options.scheduler,
      })
    this.rootPath = this.reader.configPath
    this.overridesPath = options.overridesDir ? path.resolve(options.overridesDir) : undefined
  }

  get(...args) {
    /* eslint prefer-const: 0 */
    let [name, type, cb, options] = this.arrangeArgs(args)
    if (!type) type = 'value'

    const fullPath = safeResolve(this.rootPath, name)

    let results = this.reader.readConfig(fullPath, type, cb, options)

    if (this.overridesPath) {
      const overridesPath = safeResolve(this.overridesPath, name)

      const overrides = this.reader.readConfig(overridesPath, type, cb, options)

      results = mergeConfig(results, overrides, type)
    }

    // Pass arrays by value to prevent config being modified accidentally.
    if (Array.isArray(results)) return results.slice()

    return results
  }

  getInt(filename, defaultValue) {
    if (!filename) return NaN

    const fullPath = safeResolve(this.rootPath, filename)
    const r = parseInt(this.reader.readConfig(fullPath, 'value', null, null), 10)

    if (!isNaN(r)) return r
    return parseInt(defaultValue, 10)
  }

  getDir(name, opts, done) {
    const dir = safeResolve(this.rootPath, name)

    // no callback, return promise
    if (arguments.length < 3) return this.reader.readDir(dir, opts)

    this.reader
      .readDir(dir, opts)
      .then((files) => {
        done(null, files) // keep the API consistent
      })
      .catch(done)
  }

  arrangeArgs(args) {
    /* ways get() can be called:
            config.get('thing');
            config.get('thing', type);
            config.get('thing', cb);
            config.get('thing', cb, options);
            config.get('thing', options);
            config.get('thing', type, cb);
            config.get('thing', type, options);
            config.get('thing', type, cb, options);
        */
    const fsName = args.shift()
    let fsType = null
    let cb
    let options

    for (const arg of args) {
      if ([undefined, null].includes(arg)) continue
      switch (typeof arg) {
        case 'function':
          cb = arg
          continue
        case 'object':
          options = arg
          continue
        case 'string':
          if (/^(ini|value|list|data|h?json|js|yaml|binary)$/.test(arg)) {
            fsType = arg
            continue
          }
          console.log(`unknown string: ${arg}`)
          continue
      }
      // console.log(`unknown arg: ${arg}, typeof: ${typeof arg}`);
    }

    if (!fsType) fsType = this.reader.getType(fsName)

    return [fsName, fsType, cb, options]
  }

  // Stop watching `name`. Idempotent.
  stopWatching(name) {
    const fullPath = safeResolve(this.rootPath, name)
    // close both the path itself (getDir target) and its parent (get target)
    this.reader.stopWatching(fullPath)
    this.reader.stopWatching(path.dirname(fullPath))
  }

  moduleConfig(defaultsPath, overridesPath) {
    return createConfig({
      configDir: path.join(defaultsPath, 'config'),
      overridesDir: overridesPath ? path.join(overridesPath, 'config') : undefined,
      cache: this.reader.cacheEnabled,
      watch: this.reader.watchFiles,
      allowJsFallback: this.reader.allowJsFallback,
      jsContext: this.reader.jsContext,
      scheduler: this.reader.watch.scheduler,
    })
  }

  close() {
    this.reader.close()
  }
}

export const createConfig = (options) => new Config(options)

const api = createConfig({ reader: defaultReader, configDir: defaultReader.configPath })

function mergeConfig(defaults, overrides, type) {
  switch (type) {
    case 'ini':
    case 'hjson':
    case 'json':
    case 'js':
    case 'yaml':
      return mergeStruct(JSON.parse(JSON.stringify(defaults)), overrides)
  }

  // flat list/data: a non-empty override replaces the default; an empty
  // override (e.g. a missing override file, which reads as []) leaves the
  // default in place rather than silently wiping it
  if (Array.isArray(overrides)) {
    return overrides.length ? overrides : defaults
  }

  // flat value: only a present (non-null) override replaces the default
  if (overrides != null) return overrides

  return defaults
}

const isObject = (v) => typeof v === 'object' && v !== null

function mergeStruct(defaults, overrides) {
  for (const k in overrides) {
    if (['__proto__', 'constructor'].includes(k)) continue
    if (overrides[k] === null) continue
    if (k in defaults) {
      if (isObject(overrides[k]) && isObject(defaults[k])) {
        defaults[k] = mergeStruct(defaults[k], overrides[k])
      } else {
        defaults[k] = overrides[k]
      }
    } else {
      defaults[k] = overrides[k]
    }
  }
  return defaults
}

// JSON overrides needs smtp.(json|yaml) loaded early
api.get('smtp.json')

export default api
export const get = api.get.bind(api)
