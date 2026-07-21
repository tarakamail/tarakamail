import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/constants'

import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)

// Stop accepting new connections when we are too busy

let toobusy
let was_busy = false

export function register () {
    try {
        toobusy = require('toobusy-js')
    } catch (e) {
        this.logerror(e)
        this.logerror("try: 'npm install -g toobusy-js'")
        return
    }

    this.loadConfig()

    this.register_hook('connect', 'check_busy', -100)
}

export function loadConfig () {
    let maxLag = this.config.get('toobusy.maxlag', 'value', () => {
        this.loadConfig()
    })

    maxLag = parseInt(maxLag)
    if (maxLag) {
        // This will throw an exception on error
        toobusy.maxLag(maxLag)
    }
}

export function check_busy (next) {
    if (!toobusy()) {
        was_busy = false
        return next()
    }

    if (!was_busy) {
        was_busy = true
        // Log a CRIT error at the first occurrence
        const currentLag = toobusy.lag()
        const maxLag = toobusy.maxLag()
        this.logcrit(`deferring connections: lag=${currentLag} max=${maxLag}`)
    }

    return next(DENYSOFTDISCONNECT, 'Too busy; please try again later')
}

const plugin = { check_busy, loadConfig, register }
export default plugin
