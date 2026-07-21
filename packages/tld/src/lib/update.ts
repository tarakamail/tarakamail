import { Readable } from "node:stream"
import { pipeline } from "node:stream/promises"
import * as fs from "node:fs"
import * as fsp from "node:fs/promises"
import * as path from "node:path"
import { fileURLToPath } from 'node:url'
import CommentStripper from "./comment-stripper"
const api = {}

const moduleDir = fileURLToPath(new URL('.', import.meta.url))
const packageRoot = path.resolve(moduleDir, '..', '..')
const pslFile = path.resolve(packageRoot, 'etc', 'public-suffix-list')
const PSL_URL = 'https://publicsuffix.org/list/effective_tld_names.dat'
const UA_HEADER = { 'User-Agent': 'Haraka-TLD' }

api.updatePSLfile = async (opts = {}) => {
  const isNewer = await api.isRemoteNewer(pslFile, opts)
  if (!isNewer) return false
  await api.download(pslFile, opts)
  return true
}

api.getFileStats = async (filePath = pslFile) => {
  try {
    const stats = await fsp.stat(filePath)
    if (stats.isFile()) return stats

    if (stats.isDirectory()) {
      await fsp.rmdir(filePath)
    } else {
      await fsp.unlink(filePath)
    }
    return null
  } catch {
    return null
  }
}

api.isRemoteNewer = async (dest, opts = {}) => {
  if (!dest) dest = pslFile
  const fetchImpl = opts.fetch ?? fetch
  const url = opts.url ?? PSL_URL

  const stats = await api.getFileStats(dest)
  const headers = { ...UA_HEADER }
  if (stats) headers['If-Modified-Since'] = stats.mtime.toUTCString()

  try {
    const res = await fetchImpl(url, {
      method: 'HEAD',
      headers,
      signal: AbortSignal.timeout(30_000),
    })
    return res.status === 200
  } catch {
    return false
  }
}

api.download = async (dest, opts = {}) => {
  if (!dest) dest = pslFile
  const fetchImpl = opts.fetch ?? fetch
  const url = opts.url ?? PSL_URL
  const tmpFile = `${dest}.tmp`

  const res = await fetchImpl(url, {
    headers: UA_HEADER,
    signal: AbortSignal.timeout(60_000),
  })
  if (!res.ok) throw new Error(`response code ${res.status} not handled!`)

  try {
    await pipeline(Readable.fromWeb(res.body), new CommentStripper(), fs.createWriteStream(tmpFile))
    await fsp.rename(tmpFile, dest)
  } catch (err) {
    await fsp.unlink(tmpFile).catch(() => {})
    throw err
  }
  return true
}

export default api
export const download = api.download
export const getFileStats = api.getFileStats
export const isRemoteNewer = api.isRemoteNewer
export const updatePSLfile = api.updatePSLfile
