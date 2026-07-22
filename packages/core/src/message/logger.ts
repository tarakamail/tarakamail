import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)


let logger
try {
  const loaded = require('../logger')
  logger = loaded.default ?? loaded
} catch {
  logger = {
    lognotice: console.log,
    logerror: console.error,
    logwarn: console.error,
  }
}

const api = logger

export default api
