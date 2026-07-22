
// Sorted delay-queue. Items fire in due-time order via a polling interval.
// O(n) insert (binary search would tighten it; n stays small in practice).
// O(1) fire at the head.

class TQTimer {
  constructor(id, fireTime, cb) {
    this.id = id
    this.fireTime = fireTime
    this.cb = cb
  }

  cancel() {
    this.cb = null
  }
}

class TimerQueue {
  // opts.logger: optional { debug(thisArg, msg) } used only by drain()
  constructor(interval = 1000, opts = {}) {
    this.name = '@tarakamail/core/utils/timer-queue'
    this.logger = opts.logger
    this.queue = []
    this.intervalTimer = setInterval(() => this.fire(), interval)
    this.intervalTimer.unref() // allow process to exit
  }

  add(id, ms, cb) {
    const fireTime = Date.now() + ms
    const timer = new TQTimer(id, fireTime, cb)

    if (
      this.queue.length === 0 ||
      fireTime >= this.queue[this.queue.length - 1].fireTime
    ) {
      this.queue.push(timer)
      return timer
    }

    for (let i = 0; i < this.queue.length; i++) {
      if (this.queue[i].fireTime > fireTime) {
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
    while (this.queue.length && this.queue[0].fireTime <= now) {
      const toRun = this.queue.shift()
      if (toRun.cb) toRun.cb()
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
      const toRun = this.queue.shift()
      if (toRun.cb) toRun.cb()
    }
  }

  shutdown() {
    clearInterval(this.intervalTimer)
  }
}

const api = TimerQueue

export default api
