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
module.exports = {
  section: /^\s*\[\s*([^\]]*?)\s*\]\s*$/,
  param: /^\s*([\w@:._+\-/[\]]+)\s*(?:=\s*(.*?)\s*)?$/,
  comment: /^\s*[;#].*$/,
  line: /^\s*(.*?)\s*$/,
  blank: /^\s*$/,
  continuation: /\\[ \t]*$/,
  is_integer: /^-?\d+$/,
  is_float: /^-?\d+\.\d+$/,
  is_truth: /^(?:true|yes|ok|enabled|on|1)$/i,
  is_array: /(.+)\[\]$/,
}


const __cjsDefault = module.exports
export default __cjsDefault
const __cjsNamed0 = __cjsDefault.blank
export { __cjsNamed0 as blank }
const __cjsNamed1 = __cjsDefault.comment
export { __cjsNamed1 as comment }
const __cjsNamed2 = __cjsDefault.continuation
export { __cjsNamed2 as continuation }
const __cjsNamed3 = __cjsDefault.is_array
export { __cjsNamed3 as is_array }
const __cjsNamed4 = __cjsDefault.is_float
export { __cjsNamed4 as is_float }
const __cjsNamed5 = __cjsDefault.is_integer
export { __cjsNamed5 as is_integer }
const __cjsNamed6 = __cjsDefault.is_truth
export { __cjsNamed6 as is_truth }
const __cjsNamed7 = __cjsDefault.line
export { __cjsNamed7 as line }
const __cjsNamed8 = __cjsDefault.param
export { __cjsNamed8 as param }
const __cjsNamed9 = __cjsDefault.section
export { __cjsNamed9 as section }
