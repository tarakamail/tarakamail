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
/**
 * Creates a stub function that records calls.
 *
 * Properties on the returned stub:
 *   .called    {boolean}  true after the first call
 *   .callCount {number}   number of times called
 *   .calls     {Array}    each element is an Array of arguments from one call
 *   .args      {Array}    arguments from the most recent call (undefined if never called)
 *   .thisArg   {*}        `this` from the most recent call
 *   .reset()              resets all tracking state
 *
 * @param {*} [returnValue] - value the stub returns when called
 */
exports.stub = function (returnValue) {
  function stub(...args) {
    stub.called = true
    stub.callCount++
    stub.calls.push(args)
    stub.args = args
    stub.thisArg = this
    return returnValue
  }

  stub.reset = function () {
    stub.called = false
    stub.callCount = 0
    stub.calls = []
    stub.args = undefined
    stub.thisArg = undefined
  }

  stub.reset()
  return stub
}


const __cjsDefault = module.exports
export default __cjsDefault
const __cjsNamed0 = __cjsDefault.stub
export { __cjsNamed0 as stub }
