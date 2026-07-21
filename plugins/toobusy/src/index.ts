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
// Stop accepting new connections when we are too busy

let toobusy
let was_busy = false

exports.register = function () {
    try {
        toobusy = require('toobusy-js')
    } catch (e) {
        this.logerror(e)
        this.logerror("try: 'npm install -g toobusy-js'")
        return
    }

    this.loadConfig()

    this.register_hook('connect', 'check_busy', -100)
}

exports.loadConfig = function () {
    let maxLag = this.config.get('toobusy.maxlag', 'value', () => {
        this.loadConfig()
    })

    maxLag = parseInt(maxLag)
    if (maxLag) {
        // This will throw an exception on error
        toobusy.maxLag(maxLag)
    }
}

exports.check_busy = function (next) {
    if (!toobusy()) {
        was_busy = false
        return next()
    }

    if (!was_busy) {
        was_busy = true
        // Log a CRIT error at the first occurrence
        const currentLag = toobusy.lag()
        const maxLag = toobusy.maxLag()
        this.logcrit(`deferring connections: lag=${currentLag} max=${maxLag}`)
    }

    return next(DENYSOFTDISCONNECT, 'Too busy; please try again later')
}


const __cjsDefault = module.exports
export default __cjsDefault
const __cjsNamed0 = __cjsDefault.check_busy
export { __cjsNamed0 as check_busy }
const __cjsNamed1 = __cjsDefault.loadConfig
export { __cjsNamed1 as loadConfig }
const __cjsNamed2 = __cjsDefault.register
export { __cjsNamed2 as register }
