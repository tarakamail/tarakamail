import { createRequire as __createRequire } from 'node:module'
import { fileURLToPath as __fileURLToPath } from 'node:url'
import { dirname as __pathDirname } from 'node:path'

const __nativeRequire = __createRequire(import.meta.url)
const require = (specifier) => {
  switch (specifier) {
    default: {
      const loaded = __nativeRequire(specifier)
      return loaded?.default ?? loaded
    }
  }
}
require.resolve = __nativeRequire.resolve
require.cache = __nativeRequire.cache
require.main = __nativeRequire.main
require.extensions = __nativeRequire.extensions
const module = { exports: {} }
const exports = module.exports
const __filename = __fileURLToPath(import.meta.url)
const __dirname = __pathDirname(__filename)
'use strict'

// Sorted delay-queue. Items fire in due-time order via a polling interval.
// O(n) insert (binary search would tighten it; n stays small in practice).
// O(1) fire at the head.

class TQTimer {
  constructor(id, fire_time, cb) {
    this.id = id
    this.fire_time = fire_time
    this.cb = cb
  }

  cancel() {
    this.cb = null
  }
}

class TimerQueue {
  // opts.logger: optional { debug(thisArg, msg) } used only by drain()
  constructor(interval = 1000, opts = {}) {
    this.name = '@tarakamail/utils/timer_queue'
    this.logger = opts.logger
    this.queue = []
    this.interval_timer = setInterval(() => this.fire(), interval)
    this.interval_timer.unref() // allow process to exit
  }

  add(id, ms, cb) {
    const fire_time = Date.now() + ms
    const timer = new TQTimer(id, fire_time, cb)

    if (
      this.queue.length === 0 ||
      fire_time >= this.queue[this.queue.length - 1].fire_time
    ) {
      this.queue.push(timer)
      return timer
    }

    for (let i = 0; i < this.queue.length; i++) {
      if (this.queue[i].fire_time > fire_time) {
        this.queue.splice(i, 0, timer)
        return timer
      }
    }

    throw new Error('Should never get here')
  }

  discard(id) {
    for (let i = 0; i < this.queue.length; i++) {
      if (this.queue[i].id === id) {
        this.queue[i].cancel()
        return this.queue.splice(i, 1)
      }
    }
    throw new Error(`${id} not found`)
  }

  fire() {
    if (this.queue.length === 0) return
    const now = Date.now()
    while (this.queue.length && this.queue[0].fire_time <= now) {
      const to_run = this.queue.shift()
      if (to_run.cb) to_run.cb()
    }
  }

  length() {
    return this.queue.length
  }

  drain() {
    this.logger?.debug?.(
      this,
      `Draining ${this.queue.length} items from the queue`,
    )
    while (this.queue.length) {
      const to_run = this.queue.shift()
      if (to_run.cb) to_run.cb()
    }
  }

  shutdown() {
    clearInterval(this.interval_timer)
  }
}

module.exports = TimerQueue


const __cjsDefault = module.exports
export default __cjsDefault
