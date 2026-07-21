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
// tarpit

let hooks_to_delay = [
    'connect',
    'helo',
    'ehlo',
    'mail',
    'rcpt',
    'rcpt_ok',
    'data',
    'data_post',
    'queue',
    'unrecognized_command',
    'vrfy',
    'noop',
    'rset',
    'quit',
]

exports.register = function () {
    // Register tarpit function last

    const cfg = this.config.get('tarpit.ini')
    if (cfg?.main.hooks_to_delay) {
        hooks_to_delay = cfg.main.hooks_to_delay.split(/[\s,;]+/)
    }

    for (const hook of hooks_to_delay) {
        this.register_hook(hook, 'tarpit')
    }
}

exports.tarpit = function (next, connection) {
    const { transaction } = connection
    if (!transaction) return next()

    let delay = connection.notes.tarpit

    if (!delay) delay = transaction.notes.tarpit

    if (!delay) return next()

    connection.loginfo(this, `tarpitting response for ${delay}s`)
    setTimeout(() => next(), delay * 1000)
}


const __cjsDefault = module.exports
export default __cjsDefault
const __cjsNamed0 = __cjsDefault.register
export { __cjsNamed0 as register }
const __cjsNamed1 = __cjsDefault.tarpit
export { __cjsNamed1 as tarpit }
