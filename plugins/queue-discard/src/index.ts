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
// discard

exports.register = function () {
    this.register_hook('queue', 'discard')
    this.register_hook('queue_outbound', 'discard')
}

exports.discard = (next, connection) => {
    const txn = connection.transaction

    const q_wants = txn.notes.get('queue.wants')
    if (q_wants && q_wants !== 'discard') return next()

    function discard() {
        connection.loginfo('discarding message')
        // Pretend we delivered the message
        return next(OK)
    }

    if (connection.notes.discard) return discard()
    if (txn.notes.discard) return discard()
    if (q_wants === 'discard') return discard()
    if (process.env.YES_REALLY_DO_DISCARD) return discard()

    // Allow other queue plugins to deliver
    next()
}


const __cjsDefault = module.exports
export default __cjsDefault
const __cjsNamed0 = __cjsDefault.discard
export { __cjsNamed0 as discard }
const __cjsNamed1 = __cjsDefault.register
export { __cjsNamed1 as register }
