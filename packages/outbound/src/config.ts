const api = {}
import configModule from '@tarakamail/config'
import loggerModule from '@tarakamail/core/logger'


const config = configModule
const logger = loggerModule

api.name = 'outbound/config'

function loadConfig() {
    const cfg = (api.cfg = config.get(
        'outbound.ini',
        {
            booleans: ['-disabled', '-always_split', '+enable_tls', '-local_mx_ok'],
        },
        () => {
            loadConfig()
        },
    ).main)

    if (!cfg.inetPrefer) cfg.inetPrefer = 'default'
    if (!cfg.inetPrefer.match(/^(v4|v6|default)$/)) {
        logger.warn(api, `inet_prefer is set to an invalid value: ${cfg.inetPrefer}`)
        cfg.inetPrefer = 'default'
    }

    // legacy config file support. Remove in Haraka 4.0
    if (!cfg.disabled && config.get('outbound.disabled')) {
        cfg.disabled = true
    }
    if (!cfg.enableTls && config.get('outbound.enable_tls')) {
        cfg.enableTls = true
    }
    if (!cfg.tempFailIntervals) {
        cfg.tempFailIntervals = config.get('outbound.temp_fail_intervals')
    }
    if (!cfg.maxTempFailures) {
        cfg.maxTempFailures = config.get('outbound.maxTempFailures') || 13
    }
    if (!cfg.concurrencyMax) {
        cfg.concurrencyMax = config.get('outbound.concurrency_max') || 10000
    }
    if (!cfg.connectTimeout) {
        cfg.connectTimeout = 30
    }
    if (!cfg.receivedHeader) {
        cfg.receivedHeader = config.get('outbound.received_header') || 'Haraka outbound'
    }

    api.setTempFailIntervals()
}

api.setTempFailIntervals = function () {
    // Set the outbound temp fail intervals (retry times) using the following rules:
    //   1) temp_fail_intervals takes precedence over maxTempFailures if both are specified
    //   2) if temp_fail_intervals is not specified or is illegally specified, then initialize
    //      it with the equivalent times of maxTempFailures using the original 2^N formula
    //   3) the word "none" can be specified if you do not want to retry a temp failure,
    //      equivalent behavior of specifying maxTempFailures=1
    const { cfg } = this

    // Fallback function to create an array of the original retry times
    function setOldDefaults() {
        cfg.tempFailIntervals = []
        for (let i = 1; i < cfg.maxTempFailures; i++) {
            cfg.tempFailIntervals.push(2 ** (i + 5))
        }
    }

    // Helpful error function in case of parsing failure
    function error(i, msg) {
        logger.error(api, `temp_fail_intervals syntax error parsing element ${i}: ${msg}`)
        logger.warn(api, 'Setting outbound temp_fail_intervals to old defaults')
        setOldDefaults()
    }

    // If the new value isn't specified, then create the old defaults
    if (!cfg.tempFailIntervals) {
        return setOldDefaults()
    }

    // If here then turn the text input into an expanded array of intervals (in seconds)
    // i.e, turn "1m,5m*2,1h*3" into [60,300,300,3600,3600,3600]
    // Parse manually to do better syntax checking and provide better failure messages
    const times = []
    let input = cfg.tempFailIntervals.replace(/\s+/g, '').toLowerCase()
    if (input.length === 0) return error(0, 'nothing specified')
    if (input === 'none') {
        cfg.tempFailIntervals = []
        return
    }
    input = input.split(',')

    for (let i = 0; i < input.length; i++) {
        const delay = input[i].split('*')
        if (delay.length === 1) delay.push(1)
        else if (delay.length === 2) delay[1] = Number(delay[1])
        else return error(i, 'too many *')
        if (!Number.isInteger(delay[1])) return error(i, 'multiplier is not an integer')

        if (delay[0].length < 2) error(i, 'invalid time span')
        const symbol = delay[0].charAt(delay[0].length - 1)
        let num = Number(delay[0].slice(0, -1))
        if (isNaN(num)) return error(i, 'invalid number or symbol')

        switch (symbol) {
            case 's':
                // do nothing, this is the base unit
                break
            case 'm':
                num *= 60
                break
            case 'h':
                num *= 3600
                break
            case 'd':
                num *= 86400
                break
            default:
                return error(i, 'invalid time span symbol')
        }
        // Sanity check (what should this number be?)
        if (num < 5) return error(i, 'delay time too small, should be >=5 seconds')
        for (let j = 0; j < delay[1]; j++) {
            times.push(num)
        }
    }

    // One last check, just in case...should never be true
    if (times.length === 0) return error(0, 'unexpected parsing result')

    // If here, success, so actually store the calculated array in the config
    cfg.tempFailIntervals = times
}

loadConfig()

export default api
const exportedName = api.name
export { exportedName as name }
const exportedCfg = api.cfg
export { exportedCfg as cfg }
const exportedSetTempFailIntervals = api.setTempFailIntervals
export { exportedSetTempFailIntervals as setTempFailIntervals }
