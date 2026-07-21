import * as path from "node:path"
import defaultReader, { createReader } from "./lib/reader"

// Resolve a caller-supplied config name against `base`.
// Absolute paths are an explicit, documented opt-in (e.g. /etc/services).
// Relative names must stay inside `base`; a `..` escape is rejected so a
// name can't reach files outside the configured config directory.
function safe_resolve(base, name) {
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
    this.root_path = this.reader.config_path
    this.overrides_path = options.overridesDir ? path.resolve(options.overridesDir) : undefined
  }

  get(...args) {
    /* eslint prefer-const: 0 */
    let [name, type, cb, options] = this.arrange_args(args)
    if (!type) type = 'value'

    const full_path = safe_resolve(this.root_path, name)

    let results = this.reader.read_config(full_path, type, cb, options)

    if (this.overrides_path) {
      const overrides_path = safe_resolve(this.overrides_path, name)

      const overrides = this.reader.read_config(overrides_path, type, cb, options)

      results = merge_config(results, overrides, type)
    }

    // Pass arrays by value to prevent config being modified accidentally.
    if (Array.isArray(results)) return results.slice()

    return results
  }

  getInt(filename, default_value) {
    if (!filename) return NaN

    const full_path = safe_resolve(this.root_path, filename)
    const r = parseInt(this.reader.read_config(full_path, 'value', null, null), 10)

    if (!isNaN(r)) return r
    return parseInt(default_value, 10)
  }

  getDir(name, opts, done) {
    const dir = safe_resolve(this.root_path, name)

    // no callback, return promise
    if (arguments.length < 3) return this.reader.read_dir(dir, opts)

    this.reader
      .read_dir(dir, opts)
      .then((files) => {
        done(null, files) // keep the API consistent
      })
      .catch(done)
  }

  arrange_args(args) {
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
    const fs_name = args.shift()
    let fs_type = null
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
            fs_type = arg
            continue
          }
          console.log(`unknown string: ${arg}`)
          continue
      }
      // console.log(`unknown arg: ${arg}, typeof: ${typeof arg}`);
    }

    if (!fs_type) fs_type = this.reader.getType(fs_name)

    return [fs_name, fs_type, cb, options]
  }

  // Stop watching `name`. Idempotent.
  stop_watching(name) {
    const full_path = safe_resolve(this.root_path, name)
    // close both the path itself (getDir target) and its parent (get target)
    this.reader.stop_watching(full_path)
    this.reader.stop_watching(path.dirname(full_path))
  }

  module_config(defaults_path, overrides_path) {
    return createConfig({
      configDir: path.join(defaults_path, 'config'),
      overridesDir: overrides_path ? path.join(overrides_path, 'config') : undefined,
      cache: this.reader.cache_enabled,
      watch: this.reader.watch_files,
      allowJsFallback: this.reader.allow_js_fallback,
      jsContext: this.reader.js_context,
      scheduler: this.reader.watch.scheduler,
    })
  }

  close() {
    this.reader.close()
  }
}

export const createConfig = (options) => new Config(options)

const api = createConfig({ reader: defaultReader, configDir: defaultReader.config_path })

function merge_config(defaults, overrides, type) {
  switch (type) {
    case 'ini':
    case 'hjson':
    case 'json':
    case 'js':
    case 'yaml':
      return merge_struct(JSON.parse(JSON.stringify(defaults)), overrides)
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

function merge_struct(defaults, overrides) {
  for (const k in overrides) {
    if (['__proto__', 'constructor'].includes(k)) continue
    if (overrides[k] === null) continue
    if (k in defaults) {
      if (isObject(overrides[k]) && isObject(defaults[k])) {
        defaults[k] = merge_struct(defaults[k], overrides[k])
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
