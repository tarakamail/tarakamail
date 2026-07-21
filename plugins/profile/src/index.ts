import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)

let prof

function getProfiler() {
    return (prof ??= require('v8-profiler'))
}

export const hook_connect_init = (next, conn) => {
    getProfiler().startProfiling(`Connection from: ${conn.remote.ip}`)
    next()
}

export const hook_disconnect = (next, conn) => {
    getProfiler().stopProfiling(`Connection from: ${conn.remote.ip}`)
    next()
}

const plugin = { hook_connect_init, hook_disconnect }
export default plugin
