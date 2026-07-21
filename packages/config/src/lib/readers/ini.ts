import { createRequire as __createRequire } from 'node:module'
import { fileURLToPath as __fileURLToPath } from 'node:url'
import { dirname as __pathDirname } from 'node:path'
import * as __cjsImport0 from '../regex'

const __nativeRequire = __createRequire(import.meta.url)
const require = (specifier) => {
  switch (specifier) {
    case '../regex': return __cjsImport0.default ?? __cjsImport0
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

const regex = require('../regex')

const FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype'])
const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key)

exports.load = (...args) => {
  return exports.parseIni(...args, require('node:fs').readFileSync(args[0], 'UTF-8'))
}

exports.loadPromise = async (...args) => {
  return exports.parseIni(...args, await require('node:fs/promises').readFile(args[0], 'UTF-8'))
}

exports.parseIni = (name, options = {}, data) => {
  let result = { main: {} }
  let current_sect = result.main
  let current_sect_name = 'main'
  exports.bool_matches = []
  if (options?.booleans) {
    exports.bool_matches = options.booleans.slice()
  }

  result = exports.init_booleans(options, result)

  let pre = ''

  for (let line of data.split(/\r\n|\r|\n/)) {
    if (regex.comment.test(line)) continue
    if (regex.blank.test(line)) continue

    const match = regex.section.exec(line)
    if (match) {
      current_sect_name = match[1]
      current_sect = resolveSection(result, current_sect_name, name)
      continue
    }

    if (regex.continuation.test(line)) {
      pre += line.replace(regex.continuation, '')
      continue
    }

    line = `${pre}${line}`
    pre = ''

    applyParamLine(line, current_sect, current_sect_name, name)
  }

  return result
}

function resolveSection(result, sect, name) {
  if (FORBIDDEN.has(sect)) {
    exports.logger(`Ignoring unsafe section name '[${sect}]' in config file '${name}'`)
    return {}
  }
  if (!hasOwn(result, sect)) result[sect] = {}
  return result[sect]
}

function applyParamLine(line, current_sect, current_sect_name, name) {
  const match = regex.param.exec(line)
  if (!match) {
    exports.logger(`Invalid line in config file '${name}': ${line}`)
    return
  }

  const keyName = match[1]
  const keyVal = match[2]

  const isArray = regex.is_array.test(keyName)
  const baseKey = isArray ? keyName.replace('[]', '') : keyName
  if (FORBIDDEN.has(baseKey)) {
    exports.logger(`Ignoring unsafe key '${keyName}' in config file '${name}'`)
    return
  }

  const setter = exports.getSetter(current_sect, isArray)
  assignValue(current_sect, current_sect_name, keyName, keyVal, setter)
}

function assignValue(current_sect, current_sect_name, keyName, keyVal, setter) {
  if (exports.isDeclaredBoolean(`${current_sect_name}.${keyName}`) || exports.isDeclaredBoolean(`*.${keyName}`)) {
    current_sect[keyName] = regex.is_truth.test(keyVal)
  } else if (regex.is_integer.test(keyVal)) {
    setter(keyName, parseInt(keyVal, 10))
  } else if (regex.is_float.test(keyVal)) {
    setter(keyName, parseFloat(keyVal))
  } else {
    setter(keyName, keyVal)
  }
}

exports.empty = (options) => {
  exports.bool_matches = []
  return exports.init_booleans(options, { main: {} })
}

exports.getSetter = (current_sect, isArray) => {
  if (isArray) {
    return (key, value) => {
      key = key.replace('[]', '')
      if (!hasOwn(current_sect, key) || !Array.isArray(current_sect[key])) {
        current_sect[key] = []
      }
      current_sect[key].push(value)
    }
  } else {
    return (key, value) => {
      current_sect[key] = value
    }
  }
}

exports.isDeclaredBoolean = (entry) => {
  if (exports.bool_matches.includes(entry)) return true
  return false
}

exports.init_booleans = (options, result) => {
  if (!options || !Array.isArray(options.booleans)) return result

  for (const decl of options.booleans) {
    const parsed = parseBooleanDecl(decl)
    if (!parsed) continue

    const { section, key, bool_default } = parsed
    if (section === '*') continue // wildcard, don't initialize
    if (FORBIDDEN.has(section) || FORBIDDEN.has(key)) continue

    // so boolean detection in the next section will match
    if (options.booleans.indexOf(`${section}.${key}`) === -1) {
      exports.bool_matches.push(`${section}.${key}`)
    }

    if (!hasOwn(result, section)) result[section] = {}
    result[section][key] = bool_default
  }

  return result
}

function parseBooleanDecl(decl) {
  const m = /^(?:([^. ]+)\.)?(.+)/.exec(decl)
  if (!m) return null

  let section = m[1] || 'main'
  let key = m[2]
  const bool_default = section[0] === '+' || key[0] === '+'

  if (/^[-+]/.test(section)) section = section.slice(1)
  if (/^[-+]/.test(key)) key = key.slice(1)

  return { section, key, bool_default }
}

exports.logger = (msg) => {
  console.log(msg)
}


const __cjsDefault = module.exports
export default __cjsDefault
const __cjsNamed0 = __cjsDefault.bool_matches
export { __cjsNamed0 as bool_matches }
const __cjsNamed1 = __cjsDefault.empty
export { __cjsNamed1 as empty }
const __cjsNamed2 = __cjsDefault.getSetter
export { __cjsNamed2 as getSetter }
const __cjsNamed3 = __cjsDefault.init_booleans
export { __cjsNamed3 as init_booleans }
const __cjsNamed4 = __cjsDefault.isDeclaredBoolean
export { __cjsNamed4 as isDeclaredBoolean }
const __cjsNamed5 = __cjsDefault.load
export { __cjsNamed5 as load }
const __cjsNamed6 = __cjsDefault.loadPromise
export { __cjsNamed6 as loadPromise }
const __cjsNamed7 = __cjsDefault.logger
export { __cjsNamed7 as logger }
const __cjsNamed8 = __cjsDefault.parseIni
export { __cjsNamed8 as parseIni }
