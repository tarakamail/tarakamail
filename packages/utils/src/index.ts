import * as child from "node:child_process"
import * as crypto from "node:crypto"
import * as fs from "node:fs"
import * as path from "node:path"
import FsyncWriteStreamModule from './lib/fsync_writestream'
import rfc1869Module from './lib/rfc1869'
import TimerQueueModule from './lib/timer_queue'

const api = {}


const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

api.rfc1869 = rfc1869Module
api.FsyncWriteStream = FsyncWriteStreamModule
api.TimerQueue = TimerQueueModule

api.uuid = () => crypto.randomUUID().toUpperCase()

api.in_array = function (item, array) {
  if (!array) return false
  if (!Array.isArray(array)) return false
  return array.includes(item)
}

api.to_object = function (array) {
  if (typeof array === 'string') {
    array = array.split(/[\s,;]+/)
  }
  if (!Array.isArray(array)) {
    throw 'arguments to to_object must be a string or array'
  }
  const rv = {}
  for (let i = 0; i < array.length; i++) {
    if (array[i] === undefined) {
      continue
    }
    rv[array[i]] = true
  }
  return rv
}

api.sort_keys = function (obj) {
  return Object.keys(obj).sort()
}

api.uniq = function (arr) {
  const out = []
  for (const i of arr) {
    if (out.includes(i)) continue
    out.push(i)
  }
  return out
}

api.extend = function (target, ...sources) {
  for (const source of sources) {
    if (!source) continue
    for (const [key, val] of Object.entries(source)) {
      if (UNSAFE_KEYS.has(key)) continue
      target[key] = val
    }
  }
  return target
}

api.ISODate = function (d) {
  function pad(n) {
    return n < 10 ? `0${n}` : n
  }
  return `${d.getUTCFullYear()}-\
${pad(d.getUTCMonth() + 1)}-\
${pad(d.getUTCDate())}T\
${pad(d.getUTCHours())}:\
${pad(d.getUTCMinutes())}:\
${pad(d.getUTCSeconds())}Z`
}

const _daynames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const _monnames = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
]

function _pad(num, n, p) {
  return num.toString().padStart(n, p || '0')
}

api.pad = _pad

api.date_to_str = function (d) {
  // https://www.rfc-editor.org/rfc/rfc2822#section-3.3
  return `${_daynames[d.getDay()]}, ${_pad(d.getDate(), 2)} \
${_monnames[d.getMonth()]} ${d.getFullYear()} \
${_pad(d.getHours(), 2)}:${_pad(d.getMinutes(), 2)}:\
${_pad(d.getSeconds(), 2)} \
${d.toString().match(/\sGMT([+-]\d+)/)[1]}`
}

api.node_min = function (min, cur) {
  const wants = min.split('.')
  const has = (cur || process.version.substring(1)).split('.')

  for (let i = 0; i <= 3; i++) {
    // note use of unary + for fast type conversion to num
    if (+has[i] > +wants[i]) return true
    if (+has[i] < +wants[i]) return false
  }

  // they're identical
  return true
}

api.existsSync = fs.existsSync

api.indexOfLF = function (buf, maxlength) {
  for (let i = 0; i < buf.length; i++) {
    if (maxlength && i === maxlength) break
    if (buf[i] === 0x0a) return i
  }
  return -1
}

api.prettySize = function (size) {
  if (size === 0 || !size) return 0
  const i = Math.floor(Math.log(size) / Math.log(1024))
  // https://wikipedia.org/wiki/Binary_prefix units with 1024 base
  // should use binary prefix
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB']
  return `${(size / Math.pow(1024, i)).toFixed(2) * 1}${units[i]}`
}

api.valid_regexes = function (list, file) {
  // list: an array of regexes. file: the file name containing the regex list
  const valid = []
  for (let i = 0; i < list.length; i++) {
    try {
      new RegExp(list[i])
    } catch {
      console.error(`invalid regex in ${file}, ${list[i]}`)
      continue
    }
    valid.push(list[i])
  }
  return valid // returns a list of valid regexes
}

api.regexp_escape = function (text) {
  return text.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&')
}

// Neutralize C0 controls and DEL so attacker-controlled input can't inject
// CRLF, NUL, or escape sequences into SMTP replies, syslog records (RFC 5424),
// or log lines. `replacement` defaults to removal; pass ' ' or '?' to keep the
// surrounding text legible. `keepTab` preserves HT (\x09), which RFC 5424
// permits in syslog message text.
api.sanitize = function (str, { replacement = '', keepTab = false } = {}) {
  // eslint-disable-next-line no-control-regex
  const re = keepTab ? /[\x00-\x08\x0a-\x1f\x7f]/g : /[\x00-\x1f\x7f]/g
  return String(str ?? '').replace(re, replacement)
}

api.base64 = function (str) {
  return Buffer.from(str, 'UTF-8').toString('base64')
}

api.unbase64 = function (str) {
  return Buffer.from(str, 'base64').toString('UTF-8')
}

// SMTP AUTH CRAM-MD5 challenge-response. challenge is base64-encoded per RFC 2195.
api.cram_md5_response = function (username, password, challenge) {
  const decoded = api.unbase64(challenge)
  const digest = crypto
    .createHmac('md5', password)
    .update(decoded)
    .digest('hex')
  return api.base64(`${username} ${digest}`)
}

// Fisher-Yates shuffle
// http://bost.ocks.org/mike/shuffle/
api.shuffle = function (array) {
  let m = array.length
  let t
  let i

  // While there remain elements to shuffle…
  while (m) {
    // Pick a remaining element…
    i = Math.floor(Math.random() * m--)

    // And swap it with the current element.
    t = array[m]
    array[m] = array[i]
    array[i] = t
  }

  return array
}

api.elapsed = function (start, decimal_places) {
  const diff = (Date.now() - start) / 1000 // in seconds

  if (decimal_places === undefined) {
    decimal_places = diff > 5 ? 0 : diff > 2 ? 1 : 2
  } else {
    decimal_places = parseInt(decimal_places)
    if (isNaN(decimal_places)) {
      decimal_places = 2
    }
  }
  return diff.toFixed(decimal_places)
}

api.wildcard_to_regexp = function (str) {
  return `${str
    .replace(/[-[\]/{}()*+?.,\\^$|#\s]/g, '\\$&')
    .replaceAll('\\*', '.*')
    .replaceAll('\\?', '.')}$`
}

api.line_regexp = /^([^\n]*\n)/

api.copyDir = function (srcPath, dstPath) {
  api.mkDir(dstPath)

  for (const file of fs.readdirSync(srcPath)) {
    // Ignore ".*"
    if (/^\./.test(file)) continue

    const srcFile = path.join(srcPath, file)
    const dstFile = path.join(dstPath, file)

    // lstatSync does NOT follow symlinks; copyDir refuses to traverse them
    // to prevent escaping the source root via attacker-controlled symlinks.
    const srcStat = fs.lstatSync(srcFile)

    if (srcStat.isSymbolicLink()) {
      warningMsg(`skipping symlink '${srcFile}'`)
      continue
    }
    if (srcStat.isDirectory()) {
      api.copyDir(srcFile, dstFile)
    } else if (srcStat.isFile()) {
      api.copyFile(srcFile, dstFile)
    }
  }
}

api.copyFile = function (srcFile, dstFile) {
  if (fs.existsSync(dstFile)) {
    if (fs.lstatSync(dstFile).isFile()) {
      warningMsg(`EEXIST, File exists '${dstFile}'`)
      return
    }
    throw new Error(`EEXIST but not a file: '${dstFile}'`)
  }
  api.mkDir(path.dirname(dstFile))
  fs.writeFileSync(dstFile, fs.readFileSync(srcFile))
  createMsg(dstFile)
}

api.createFile = function (filePath, data, info = {}, force = false) {
  if (fs.existsSync(filePath) && !force) {
    throw new Error(`${filePath} already exists`)
  }
  api.mkDir(path.dirname(filePath))
  const output = data.replace(/%(\w+)%/g, (_, m1) => info[m1])
  fs.writeFileSync(filePath, output)
}

function createMsg(dirPath) {
  console.log(`\x1b[32mcreate\x1b[0m: ${dirPath}`)
}

function warningMsg(msg) {
  console.error(`\x1b[31mwarning\x1b[0m: ${msg}`)
}

api.mkDir = function (dstPath) {
  if (fs.existsSync(dstPath)) {
    if (fs.lstatSync(dstPath).isDirectory()) return
    throw new Error(`EEXIST but not a directory: '${dstPath}'`)
  }
  fs.mkdirSync(dstPath, { recursive: true })
  createMsg(dstPath)
}

api.getGitCommitId = (dir) =>
  child
    .spawnSync('git', ['-C', dir, 'show', '--format=%h', '--no-patch'])
    .stdout?.toString()
    ?.trim()

api.getVersion = function (pkgDir) {
  const pkg = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json')))
  let version = pkg.version

  if (fs.existsSync(path.join(pkgDir, '.git'))) {
    const commitId = api.getGitCommitId(pkgDir)
    if (commitId) version += `/${commitId}`
  }

  return version
}

export default api
export const FsyncWriteStream = api.FsyncWriteStream
export const ISODate = api.ISODate
export const TimerQueue = api.TimerQueue
export const base64 = api.base64
export const copyDir = api.copyDir
export const copyFile = api.copyFile
export const cram_md5_response = api.cram_md5_response
export const createFile = api.createFile
export const date_to_str = api.date_to_str
export const elapsed = api.elapsed
export const existsSync = api.existsSync
export const extend = api.extend
export const getGitCommitId = api.getGitCommitId
export const getVersion = api.getVersion
export const in_array = api.in_array
export const indexOfLF = api.indexOfLF
export const line_regexp = api.line_regexp
export const mkDir = api.mkDir
export const node_min = api.node_min
export const pad = api.pad
export const prettySize = api.prettySize
export const regexp_escape = api.regexp_escape
export const rfc1869 = api.rfc1869
export const sanitize = api.sanitize
export const shuffle = api.shuffle
export const sort_keys = api.sort_keys
export const to_object = api.to_object
export const unbase64 = api.unbase64
export const uniq = api.uniq
export const uuid = api.uuid
export const valid_regexes = api.valid_regexes
export const wildcard_to_regexp = api.wildcard_to_regexp
