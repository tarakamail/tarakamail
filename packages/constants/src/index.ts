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

const { constants: fs_const } = require('node:fs')

const translationTable = {}

exports.cont = 900
exports.stop = 901
exports.deny = 902
exports.denysoft = 903
exports.denydisconnect = 904
exports.disconnect = 905
exports.ok = 906
exports.next_hook = 907
exports.delay = 908
exports.denysoftdisconnect = 909
exports.write_excl =
  fs_const.O_CREAT | fs_const.O_TRUNC | fs_const.O_WRONLY | fs_const.O_EXCL

exports.import = function (object) {
  for (const k in exports) {
    if (['import', 'translate', 'connection'].includes(k)) continue
    if (Object.prototype.hasOwnProperty.call(exports, k)) {
      object[k.toUpperCase()] = exports[k]
    }
  }
}

exports.translate = function (value) {
  if (Object.keys(translationTable).length === 0) {
    for (const k in exports) {
      if (typeof exports[k] === 'number') {
        translationTable[exports[k]] = k.toUpperCase()
      }
    }
  }

  return translationTable[value] || 'UNKNOWN'
}

exports.import(exports)

exports.connection = {
  state: {
    CMD: 1,
    LOOP: 2,
    DATA: 3,
    PAUSE: 4,
    PAUSE_SMTP: 5,
    PAUSE_DATA: 6,
    DISCONNECTING: 99,
    DISCONNECTED: 100,
  },
}

for (const state of Object.keys(exports.connection.state)) {
  exports.connection.state[`STATE_${state}`] = exports.connection.state[state]
}


const __cjsDefault = module.exports
export default __cjsDefault
const __cjsNamed0 = __cjsDefault.connection
export { __cjsNamed0 as connection }
const __cjsNamed1 = __cjsDefault.cont
export { __cjsNamed1 as cont }
const __cjsNamed2 = __cjsDefault.delay
export { __cjsNamed2 as delay }
const __cjsNamed3 = __cjsDefault.deny
export { __cjsNamed3 as deny }
const __cjsNamed4 = __cjsDefault.denydisconnect
export { __cjsNamed4 as denydisconnect }
const __cjsNamed5 = __cjsDefault.denysoft
export { __cjsNamed5 as denysoft }
const __cjsNamed6 = __cjsDefault.denysoftdisconnect
export { __cjsNamed6 as denysoftdisconnect }
const __cjsNamed7 = __cjsDefault.disconnect
export { __cjsNamed7 as disconnect }
const __cjsNamed8 = __cjsDefault.import
export { __cjsNamed8 as import }
const __cjsNamed9 = __cjsDefault.next_hook
export { __cjsNamed9 as next_hook }
const __cjsNamed10 = __cjsDefault.ok
export { __cjsNamed10 as ok }
const __cjsNamed11 = __cjsDefault.stop
export { __cjsNamed11 as stop }
const __cjsNamed12 = __cjsDefault.translate
export { __cjsNamed12 as translate }
const __cjsNamed13 = __cjsDefault.write_excl
export { __cjsNamed13 as write_excl }
