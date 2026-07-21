import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)

const api = {}


api.load = (name) => {
  return require('node:fs').readFileSync(name)
}

api.loadPromise = async (name) => {
  return {
    path: name,
    data: await require('node:fs/promises').readFile(name),
  }
}

api.empty = () => {
  return null
}

export default api
export const empty = api.empty
export const load = api.load
export const loadPromise = api.loadPromise
