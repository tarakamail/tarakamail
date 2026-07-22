import constants from '../constants/index'

/**
 * The small contract core needs from an outbound implementation. The real
 * implementation lives in @tarakamail/outbound; this package deliberately
 * ships a successful discard implementation so an SMTP server can be inbound
 * only without pulling a delivery engine into its dependency graph.
 */
export function createDiscardOutbound() {
  const api = {
    name: 'outbound/discard',
    async initQueue() {},
    async scanQueuePids() { return [] },
    async loadPidQueue() {},
    async flushQueue() {},
    async ensureQueueDir() {},
    async listQueue() { return [] },
    async statQueue() { return { queue: 0 } },
    stats() { return { queue: 0 } },
    getStats() { return '0/0/0' },
    start() {},
    close() {},
    sendEmail(_from, _to, _contents, next) {
      next?.(constants.ok, 'Message discarded')
    },
    sendTransEmail(_transaction, next) {
      next?.(constants.ok, 'Message discarded')
    },
  }
  return api
}

const outbound = createDiscardOutbound()
export default outbound
