import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)


let logger
try {
  logger = require('../logger')
} catch {
  logger = {
    lognotice: console.log,
    logerror: console.error,
    logwarn: console.error,
  }
}

const api = logger

export default api
