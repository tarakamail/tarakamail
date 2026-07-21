import * as path from "node:path"
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)

const api = {}


// Resolve to an absolute module id. Callers may pass a path relative to
// cwd; bare require() would otherwise resolve it relative to this file.
function module_id(name) {
  return require.resolve(path.resolve(name))
}

// require() caches modules, so without busting the cache an edited .js
// config (or a changed process.env it reads) would never be picked up by
// the file watcher. Bust it so .js hot-reloads like every other format.
function fresh_require(name) {
  const id = module_id(name)
  delete require.cache[id]
  return require(id)
}

api.load = (name) => {
  return fresh_require(name)
}

api.loadPromise = async (name) => {
  return fresh_require(name)
}

api.empty = () => {
  return {}
}

export default api
export const empty = api.empty
export const load = api.load
export const loadPromise = api.loadPromise
