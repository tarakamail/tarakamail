import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)

let prof

function getProfiler() {
    return (prof ??= require('v8-profiler'))
}

export const hookConnectInit = (next, conn) => {
    getProfiler().startProfiling(`Connection from: ${conn.remote.ip}`)
    next()
}

export const hookDisconnect = (next, conn) => {
    getProfiler().stopProfiling(`Connection from: ${conn.remote.ip}`)
    next()
}

const plugin = { hookConnectInit, hookDisconnect }
export default plugin
