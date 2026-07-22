import { domainToASCII, domainToUnicode } from "node:url"
import fs from "node:fs"
import * as fsp from "node:fs/promises"
import * as path from "node:path"
import { fileURLToPath } from 'node:url'
import * as readline from "node:readline"
import update from "./update"
const api = {}


const moduleDir = fileURLToPath(new URL('.', import.meta.url))
const packageRoot = path.resolve(moduleDir, '..', '..')

const regex = {
  comment: /^\s*[;#].*$/,
}

const logger = {
  log: (message) => {
    if (!api.suppressLogs) console.log(message)
  },
}

api.suppressLogs = false
api.setLogSuppressed = (value) => {
  api.suppressLogs = Boolean(value)
}

api.publicSuffixList = new Map()
api.topLevelTlds = new Set()
api.twoLevelTlds = new Set()
api.threeLevelTlds = new Set()

const normalizeHost = (host) => {
  host = host.toLowerCase()

  if (/^xn--|\.xn--/.test(host)) {
    const unicode = domainToUnicode(host)
    if (unicode) host = unicode
  }

  return host
}

api.isPublicSuffix = (host) => {
  if (!host) return false
  host = normalizeHost(host)

  if (api.publicSuffixList.has(host)) return true

  const upOneLevel = host.split('.').slice(1).join('.') // co.uk -> uk
  if (!upOneLevel) return false // no dot?

  const wildHost = `*.${upOneLevel}`
  if (api.publicSuffixList.has(wildHost)) {
    // check exception list
    if (api.publicSuffixList.has(`!${host}`)) return false
    return true // matched a wildcard, ex: *.uk
  }

  return false
}

api.getOrganizationalDomain = (host) => {
  // the domain that was registered with a domain name registrar. See
  // https://datatracker.ietf.org/doc/draft-kucherawy-dmarc-base/?include_text=1
  //   section 3.2

  if (!host) return null
  host = normalizeHost(host)

  // www.example.com -> [ com, example, www ]
  const labels = host.split('.').reverse()

  // 4.3 Search the public suffix list for the name that matches the
  //     largest number of labels found in the subject DNS domain.
  let greatest = 0
  for (let i = 1; i <= labels.length; i++) {
    if (!labels[i - 1]) return null // dot w/o label
    const tld = labels.slice(0, i).reverse().join('.')
    if (api.isPublicSuffix(tld)) {
      greatest = i + 1
    } else if (api.publicSuffixList.has(`!${tld}`)) {
      greatest = i
    }
  }

  // 4.4 Construct a new DNS domain name using the name that matched
  //     from the public suffix list and prefixing to it the "x+1"th
  //     label from the subject domain.
  if (greatest === 0) return null // no valid TLD
  if (greatest > labels.length) return null // not enough labels
  if (greatest === labels.length) return host // same

  return labels.slice(0, greatest).reverse().join('.')
}

api.splitHostname = (host, level) => {
  if (typeof host !== 'string') return []

  if (!level || level < 1 || level > 3) {
    level = 2
  }

  // TLD sets store punycode/ASCII, so normalize Unicode IDN input.
  // domainToASCII returns '' for malformed input; fall back to the original.
  const ascii = (domainToASCII(host) || host).toLowerCase()
  const split = ascii.split('.').reverse()
  let domain = ''
  // TLD
  if (level >= 1 && split[0] && api.topLevelTlds.has(split[0])) {
    domain = split.shift() + domain
  }
  // 2nd TLD
  if (level >= 2 && split[0] && api.twoLevelTlds.has(`${split[0]}.${domain}`)) {
    domain = `${split.shift()}.${domain}`
  }
  // 3rd TLD
  if (level >= 3 && split[0] && api.threeLevelTlds.has(`${split[0]}.${domain}`)) {
    domain = `${split.shift()}.${domain}`
  }
  // Domain
  if (split[0]) {
    domain = `${split.shift()}.${domain}`
  }
  return [split.reverse().join('.'), domain]
}

api.asParts = (host) => {
  const r = { tld: '', org: '', host: '' }

  host = normalizeHost(host)
  if (!host) return r

  const labels = host.split('.').reverse()

  let greatest = 0
  for (let i = 1; i <= labels.length; i++) {
    if (!labels[i - 1]) return r // dot w/o label
    const tld = labels.slice(0, i).reverse().join('.')
    if (api.isPublicSuffix(tld)) {
      greatest = i + 1
    } else if (api.publicSuffixList.has(`!${tld}`)) {
      greatest = i
    }
  }

  if (greatest === 0) return r // no valid TLD
  r.tld = labels
    .slice(0, greatest - 1)
    .reverse()
    .join('.')
  r.org = labels
    .slice(greatest - 1, greatest)
    .reverse()
    .join('.')
  r.host = labels.slice(greatest).reverse().join('.')
  return r
}

// Refuse a reload if the new container differs in size by more than 10% from
// the old one. Guards against partial/truncated files. Skipped on first load
// (current size 0).
const reloadSizeTolerance = 0.1

const withinTolerance = (nextSize, currentSize, label) => {
  if (currentSize === 0) return true
  const drift = Math.abs(nextSize - currentSize) / currentSize
  if (drift > reloadSizeTolerance) {
    logger.log(
      `${label} reload size drift ${(drift * 100).toFixed(1)}% exceeds ${reloadSizeTolerance * 100}% (${currentSize} -> ${nextSize}); keeping existing`,
    )
    return false
  }
  return true
}

// Build a fresh PSL map from disk. Caller swaps it into api atomically;
// if the load fails or yields nothing usable, the existing map is untouched.
const buildPslMap = async () => {
  // Parsing rules: http://publicsuffix.org/list/
  const entries = await loadListFromFile('public-suffix-list')
  const next = new Map()
  for (const entry of entries) {
    const suffix = entry.split(/\s/).shift()
    if (!suffix) continue
    if (suffix.startsWith('//')) continue
    // Exception rules (`!name`) are stored under their literal key;
    // is_public_suffix and get_organizational_domain look them up by that form.
    next.set(suffix, [])
  }
  return next
}

// Best-effort: any failure logs a warning and leaves the existing map intact.
// Initial-load failure is caught by the post-condition check in `api.ready`.
api.loadPublicSuffixList = async () => {
  let next
  try {
    next = await buildPslMap()
  } catch (err) {
    logger.log(`public-suffix-list reload failed: ${err.message}; keeping existing`)
    return
  }
  if (next.size === 0) {
    logger.log('public-suffix-list reload produced an empty map; keeping existing')
    return
  }
  if (!withinTolerance(next.size, api.publicSuffixList.size, 'public-suffix-list')) return

  api.publicSuffixList = next
  logger.log(`loaded Public Suffixes: ${next.size} `)
}

const buildTldSets = async () => {
  const [top, two, three, extra] = await Promise.all([
    loadListFromFile('top-level-tlds'),
    loadListFromFile('two-level-tlds'),
    loadListFromFile('three-level-tlds'),
    loadListFromFile('extra-tlds'),
  ])

  const sets = { top: new Set(top), two: new Set(two), three: new Set(three) }
  for (const tld of extra) {
    const s = tld.split('.')
    if (s.length === 2) sets.two.add(tld)
    else if (s.length === 3) sets.three.add(tld)
  }
  return sets
}

api.loadTldFiles = async () => {
  let next
  try {
    next = await buildTldSets()
  } catch (err) {
    logger.log(`tld files reload failed: ${err.message}; keeping existing`)
    return
  }

  for (const t of ['top', 'two', 'three']) {
    if (next[t].size === 0) {
      logger.log(`${t} tld reload produced an empty set; keeping existing`)
      continue
    }
    const property = `${t}LevelTlds`
    if (withinTolerance(next[t].size, api[property].size, `${t}-level-tlds`)) {
      api[property] = next[t]
    } else {
      logger.log(`skipping ${t}-level-tlds reload due to size drift`)
    }
  }

  logger.log(`loaded TLD files: 1=${next.top.size} 2=${next.two.size} 3=${next.three.size}`)
}

const loadListFromFile = async (name) => {
  let filePath = path.resolve(packageRoot, 'etc', name)
  try {
    await fsp.access(filePath)
  } catch {
    // not loaded by Haraka, use local path
    filePath = path.resolve('etc', name)
  }

  const result = []
  const rl = readline.createInterface({ input: fs.createReadStream(filePath), crlfDelay: Infinity })

  for await (const line of rl) {
    const trimmed = line.trim()
    if (!trimmed || regex.comment.test(trimmed)) continue
    result.push(trimmed.toLowerCase())
  }

  return result
}

// Populate all lists on load. Callers can await api.ready before use.
// Reloads are best-effort and log on failure, so this is the only place that
// can signal a hard initial-load failure.
api.ready = (async () => {
  await api.loadTldFiles()
  await api.loadPublicSuffixList()
  if (
    api.publicSuffixList.size === 0 ||
    api.topLevelTlds.size === 0 ||
    api.twoLevelTlds.size === 0 ||
    api.threeLevelTlds.size === 0
  ) {
    throw new Error('@tarakamail/core/tld initial load failed: one or more lists are empty')
  }
})()

// every 15 days, check for an update. If updated, reload the PSL.
// The catch is only for update.updatePSLfile (HTTP/disk); load_public_suffix_list
// is best-effort and never throws.
setInterval(
  async () => {
    try {
      const updated = await update.updatePSLfile()
      if (updated) await api.loadPublicSuffixList()
    } catch (err) {
      logger.log(`PSL update check failed: ${err.message}`)
    }
  },
  15 * 86400 * 1000,
).unref()

export default api
export const asParts = api.asParts
export const getOrganizationalDomain = api.getOrganizationalDomain
export const isPublicSuffix = api.isPublicSuffix
export const loadPublicSuffixList = api.loadPublicSuffixList
export const loadTldFiles = api.loadTldFiles
export const publicSuffixList = api.publicSuffixList
export const ready = api.ready
export const splitHostname = api.splitHostname
export const threeLevelTlds = api.threeLevelTlds
export const topLevelTlds = api.topLevelTlds
export const twoLevelTlds = api.twoLevelTlds
