import regex from "../regex"
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)

const api = {}


const FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype'])
const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key)
const camelCaseName = (name) => {
  if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(name)) return name
  return name.replace(/_+([a-zA-Z0-9])/g, (_match, character) => character.toUpperCase())
}

api.load = (...args) => {
  return api.parseIni(...args, require('node:fs').readFileSync(args[0], 'UTF-8'))
}

api.loadPromise = async (...args) => {
  return api.parseIni(...args, await require('node:fs/promises').readFile(args[0], 'UTF-8'))
}

api.parseIni = (name, options = {}, data) => {
  let result = { main: {} }
  let currentSect = result.main
  let currentSectName = 'main'
  api.boolMatches = []
  if (options?.booleans) {
    api.boolMatches = options.booleans.slice()
  }

  result = api.initBooleans(options, result)

  let pre = ''

  for (let line of data.split(/\r\n|\r|\n/)) {
    if (regex.comment.test(line)) continue
    if (regex.blank.test(line)) continue

    const match = regex.section.exec(line)
    if (match) {
      currentSectName = match[1]
      currentSect = resolveSection(result, currentSectName, name)
      continue
    }

    if (regex.continuation.test(line)) {
      pre += line.replace(regex.continuation, '')
      continue
    }

    line = `${pre}${line}`
    pre = ''

    applyParamLine(line, currentSect, currentSectName, name)
  }

  return result
}

function resolveSection(result, sect, name) {
  if (FORBIDDEN.has(sect)) {
    api.logger(`Ignoring unsafe section name '[${sect}]' in config file '${name}'`)
    return {}
  }
  const sectionName = camelCaseName(sect)
  if (!hasOwn(result, sectionName)) result[sectionName] = {}
  return result[sectionName]
}

function applyParamLine(line, currentSect, currentSectName, name) {
  const match = regex.param.exec(line)
  if (!match) {
    api.logger(`Invalid line in config file '${name}': ${line}`)
    return
  }

  const rawKeyName = match[1]
  const keyName = camelCaseName(rawKeyName)
  const keyVal = match[2]

  const isArray = regex.isArray.test(rawKeyName)
  const rawBaseKey = isArray ? rawKeyName.replace('[]', '') : rawKeyName
  const baseKey = isArray ? keyName.replace('[]', '') : keyName
  if (FORBIDDEN.has(rawBaseKey)) {
    api.logger(`Ignoring unsafe key '${keyName}' in config file '${name}'`)
    return
  }

  const setter = api.getSetter(currentSect, isArray)
  assignValue(currentSect, currentSectName, rawKeyName, keyName, keyVal, setter)
}

function assignValue(currentSect, currentSectName, rawKeyName, keyName, keyVal, setter) {
  if (api.isDeclaredBoolean(`${currentSectName}.${rawKeyName}`) || api.isDeclaredBoolean(`*.${rawKeyName}`)) {
    currentSect[keyName] = regex.isTruth.test(keyVal)
  } else if (regex.isInteger.test(keyVal)) {
    setter(keyName, parseInt(keyVal, 10))
  } else if (regex.isFloat.test(keyVal)) {
    setter(keyName, parseFloat(keyVal))
  } else {
    setter(keyName, keyVal)
  }
}

api.empty = (options) => {
  api.boolMatches = []
  return api.initBooleans(options, { main: {} })
}

api.getSetter = (currentSect, isArray) => {
  if (isArray) {
    return (key, value) => {
      key = key.replace('[]', '')
      if (!hasOwn(currentSect, key) || !Array.isArray(currentSect[key])) {
        currentSect[key] = []
      }
      currentSect[key].push(value)
    }
  } else {
    return (key, value) => {
      currentSect[key] = value
    }
  }
}

api.isDeclaredBoolean = (entry) => {
  if (api.boolMatches.includes(entry)) return true
  return false
}

api.initBooleans = (options, result) => {
  if (!options || !Array.isArray(options.booleans)) return result

  for (const decl of options.booleans) {
    const parsed = parseBooleanDecl(decl)
    if (!parsed) continue

    const { section, key, boolDefault } = parsed
    if (section === '*') continue // wildcard, don't initialize
    if (FORBIDDEN.has(section) || FORBIDDEN.has(key)) continue

    // so boolean detection in the next section will match
    if (options.booleans.indexOf(`${section}.${key}`) === -1) {
      api.boolMatches.push(`${section}.${key}`)
    }

    const sectionName = camelCaseName(section)
    if (!hasOwn(result, sectionName)) result[sectionName] = {}
    result[sectionName][camelCaseName(key)] = boolDefault
  }

  return result
}

function parseBooleanDecl(decl) {
  const m = /^(?:([^. ]+)\.)?(.+)/.exec(decl)
  if (!m) return null

  let section = m[1] || 'main'
  let key = m[2]
  const boolDefault = section[0] === '+' || key[0] === '+'

  if (/^[-+]/.test(section)) section = section.slice(1)
  if (/^[-+]/.test(key)) key = key.slice(1)

  return { section, key, boolDefault }
}

api.logger = (msg) => {
  console.log(msg)
}

export default api
export const boolMatches = api.boolMatches
export const empty = api.empty
export const getSetter = api.getSetter
export const initBooleans = api.initBooleans
export const isDeclaredBoolean = api.isDeclaredBoolean
export const load = api.load
export const loadPromise = api.loadPromise
export const logger = api.logger
export const parseIni = api.parseIni
