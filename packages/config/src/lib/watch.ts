import fs from "node:fs"
import * as path from "node:path"

const systemScheduler = {
  setTimeout: (...args) => setTimeout(...args),
  clearTimeout: (timer) => clearTimeout(timer),
  setInterval: (...args) => setInterval(...args),
  clearInterval: (timer) => clearInterval(timer),
}

export class WatchRegistry {
  constructor(options = {}) {
    this.fs = options.fs ?? fs
    this.scheduler = options.scheduler ?? systemScheduler
    this.enoent = { timer: false, files: new Set(), dirs: new Set() }
    this.watchers = {}
    this.sedation_timers = {}
  }

// Reload a watched config file. Used by every watch path so they behave
// alike. Never throws: a parse failure leaves the previously cached value
// in effect, logs the failure distinctly, and passes the error to the
// callback. The caller's fs.watch stays active, so once the file is
// corrected the next event reloads the now-valid config.
  reload(reader, name, args) {
  reader.load_config(name, args.type, args.options)
  const err =
    typeof reader.last_load_error === 'function' ? reader.last_load_error(name, args.type, args.options) : undefined
  if (err) {
    console.error(`Reload of ${name} failed; keeping previous config (watching for a fix): ${err.message}`)
  } else {
    console.log(`Reloaded file: ${name}`)
  }
  if (typeof args.cb === 'function') args.cb(err || undefined)
  return err
  }

  ensure_enoent_timer(reader) {
  if (this.enoent.timer) return
  const registry = this
  // Create timer
  this.enoent.timer = this.scheduler.setInterval(() => {
    for (const file of registry.enoent.files) {
      registry.fs.stat(file, (err) => {
        if (err) return
        // File now exists
        registry.enoent.files.delete(file)
        const args = reader._read_args[file]
        registry.reload(reader, file, args)
        registry.watchers[file] = registry.fs.watch(
          file,
          { persistent: false },
          registry.onEvent(reader, file, args),
        )
      })
    }
    for (const dir of registry.enoent.dirs) {
      registry.fs.stat(dir, (err) => {
        if (err) return
        // Dir now exists; re-enter Watch.dir which (re)attaches the watcher.
        registry.enoent.dirs.delete(dir)
        registry.dir(reader, dir)
      })
    }
  }, 60 * 1000)
  this.enoent.timer.unref?.() // don't block process exit
  }

  file(reader, name, type, cb, options) {
  // This works on all OS's, but watch_dir() above is preferred for Linux and
  // Windows as it is far more efficient.
  // NOTE: we need a fs.watch per file. It's impossible to watch non-existent
  // files. Instead, note which files we attempted
  // to watch that returned ENOENT and fs.stat each periodically
  if (this.watchers[name] || (options && options.no_watch)) return

  try {
    this.watchers[name] = this.fs.watch(
      name,
      { persistent: false },
      this.onEvent(reader, name, { type, options, cb }),
    )
  } catch (e) {
    if (e.code === 'ENOENT') {
      // ignore error when ENOENT
      this.enoent.files.add(name)
      this.ensure_enoent_timer(reader)
    } else {
      console.error(`Error watching config file: ${name} : ${e}`)
    }
  }
  }

// Watch a directory; reload any tracked file inside it on change.
// https://nodejs.org/api/fs.html#fs_fs_watch_filename_options_listener
  dir(reader, dir_path) {
  const cp = dir_path || reader.config_path
  if (this.watchers[cp]) return
  const registry = this

  try {
    this.watchers[cp] = this.fs.watch(cp, { persistent: false }, (fse, filename) => {
      if (!filename) return
      const full_path = path.join(cp, filename)
      const args = reader._read_args[full_path]
      if (!args) return
      // getDir() registers the directory path itself in _read_args (as { opts });
      // its own recursive watcher (watch.dir2) handles reloads. Reloading it here
      // would call load_config() on a directory and throw EISDIR.
      if (args.opts) return
      if (args.options?.no_watch) return
      if (registry.sedation_timers[full_path]) {
        registry.scheduler.clearTimeout(registry.sedation_timers[full_path])
      }
      registry.sedation_timers[full_path] = registry.scheduler.setTimeout(() => {
        delete registry.sedation_timers[full_path]
        registry.reload(reader, full_path, args)
      }, 5 * 1000)
    })
    this.watchers[cp].unref?.()
  } catch (e) {
    if (e.code === 'ENOENT') {
      // callers may track files under dirs that don't exist yet. Poll
      // quietly and attach the watcher once the dir is created.
      this.enoent.dirs.add(cp)
      this.ensure_enoent_timer(reader)
    } else {
      console.error(`Error watching directory ${cp}(${e})`)
    }
  }
  }

// used by getDir
  dir2(reader, dirPath) {
  if (this.watchers[dirPath]) return
  const watchOpts = { persistent: false, recursive: true }
  const registry = this

  // recursive is only supported on Windows (win32, win64) and macOS (darwin)
  if (!/win|darwin/.test(process.platform)) watchOpts.recursive = false

  this.watchers[dirPath] = this.fs.watch(dirPath, watchOpts, (fse, filename) => {
    // console.log(`event: ${fse}, ${filename}`);
    if (!filename) return
    const full_path = path.join(dirPath, filename)
    const args = reader._read_args[dirPath]
    // console.log(args);
    if (registry.sedation_timers[full_path]) {
      registry.scheduler.clearTimeout(registry.sedation_timers[full_path])
    }
    registry.sedation_timers[full_path] = registry.scheduler.setTimeout(() => {
      delete registry.sedation_timers[full_path]
      // args may be stale after caller teardown
      if (typeof args?.opts?.watchCb === 'function') args.opts.watchCb()
    }, 2 * 1000)
  })
  this.watchers[dirPath].unref?.()
  }

// Close the watcher on `target` and clear any sedation timers under it. Idempotent.
  close(reader, target) {
  if (this.watchers[target]) {
    try {
      this.watchers[target].close()
    } catch (ignore) {}
    delete this.watchers[target]
  }
  const prefix = target.endsWith(path.sep) ? target : target + path.sep
  for (const key of Object.keys(this.sedation_timers)) {
    if (key === target || key.startsWith(prefix)) {
      this.scheduler.clearTimeout(this.sedation_timers[key])
      delete this.sedation_timers[key]
    }
  }
  if (reader?._read_args?.[target]) {
    delete reader._read_args[target]
  }
  }

// Close every watcher and clear every sedation timer.
  closeAll() {
  for (const target of Object.keys(this.watchers)) {
    try {
      this.watchers[target].close()
    } catch (ignore) {}
    delete this.watchers[target]
  }
  for (const key of Object.keys(this.sedation_timers)) {
    this.scheduler.clearTimeout(this.sedation_timers[key])
    delete this.sedation_timers[key]
  }
  this.enoent.files.clear()
  this.enoent.dirs.clear()
  if (this.enoent.timer) {
    this.scheduler.clearInterval(this.enoent.timer)
    this.enoent.timer = false
  }
  }

  onEvent(reader, name, args) {
  const registry = this
  return (fse) => {
    if (registry.sedation_timers[name]) {
      registry.scheduler.clearTimeout(registry.sedation_timers[name])
    }

    registry.sedation_timers[name] = registry.scheduler.setTimeout(() => {
      delete registry.sedation_timers[name]
      registry.reload(reader, name, args)
    }, 5 * 1000)

    if (fse !== 'rename') return
    // https://github.com/joyent/node/issues/2062
    // After a rename event, re-watch the file
    registry.watchers[name].close()
    try {
      registry.watchers[name] = registry.fs.watch(
        name,
        { persistent: false },
        registry.onEvent(reader, name, args),
      )
    } catch (e) {
      if (e.code === 'ENOENT') {
        registry.enoent.files.add(name)
        registry.ensure_enoent_timer(reader)
      } else {
        console.error(`Error watching file: ${name} : ${e}`)
      }
    }
  }
  }
}

export const createWatchRegistry = (options) => new WatchRegistry(options)

const defaultWatchRegistry = createWatchRegistry()

export default defaultWatchRegistry
