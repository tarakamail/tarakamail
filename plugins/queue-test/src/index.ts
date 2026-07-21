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
const fs = require('node:fs')
const os = require('node:os')

const tempDir = os.tmpdir()

exports.hook_queue = function (next, connection) {
    const txn = connection?.transaction
    if (!txn) return next()

    const file_path = `${tempDir}/mail_${txn.uuid}.eml`
    const ws = fs.createWriteStream(file_path)
    connection.logdebug(this, `Saving to ${file_path}`)
    ws.once('close', () => next(OK))
    connection.transaction.message_stream.pipe(ws)
}


const __cjsDefault = module.exports
export default __cjsDefault
const __cjsNamed0 = __cjsDefault.hook_queue
export { __cjsNamed0 as hook_queue }
