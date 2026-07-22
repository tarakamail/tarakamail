import osModule from 'node:os'


const os = osModule
const platformDot = `${['win32', 'win64'].includes(process.platform) ? '' : '__tmp__'}.`

let QFILECOUNTER = 0

const _qfile = {
    // File Name Format: $arrival_$nextattempt_$attempts_$pid_$uniquetag_$counter_$host
    hostname: (hostname) => {
        if (!hostname) hostname = os.hostname()
        return hostname.replace(/\\/g, '\\057').replace(/:/g, '\\072').replace(/_/g, '\\137')
    },

    name(overrides) {
        const o = overrides || {}
        const time = _qfile.time()
        return [
            o.arrival || time,
            o.nextAttempt || time,
            o.attempts || 0,
            o.pid || process.pid,
            o.uid || _qfile.rndUnique(),
            _qfile.nextCounter(),
            this.hostname(o.host),
        ].join('_')
    },

    time: () => new Date().getTime(),

    nextCounter: () => {
        QFILECOUNTER = QFILECOUNTER < 10000 ? QFILECOUNTER + 1 : 0
        return QFILECOUNTER
    },

    rndUnique: (len = 6) => {
        const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
        const result = []
        for (let i = len; i > 0; --i) {
            result.push(chars[Math.floor(Math.random() * chars.length)])
        }
        return result.join('')
    },

    parts: (filename) => {
        if (!filename) throw new Error('No filename provided')

        const partsExpectedOld = 4
        const partsExpectedCurrent = 7
        let p = filename.split('_')

        // bail on unknown split lengths
        switch (p.length) {
            case partsExpectedOld:
            case partsExpectedCurrent:
                break
            default:
                return null
        }

        const time = _qfile.time()
        if (p.length === partsExpectedOld) {
            // parse the previous string structure
            // $nextattempt_$attempts_$pid_$uniq.$host
            // 1484878079415_0_12345_8888.mta1.example.com
            // var fn_re = /^(\d+)_(\d+)_(\d+)(_\d+\..*)$/
            // match[1] = $nextattempt
            // match[2] = $attempts
            // match[3] = $pid
            // match[4] = $uniq.$my_hostname
            const fnRe = /^(\d+)_(\d+)_(\d+)_(\d+)\.(.*)$/
            const match = filename.match(fnRe)
            if (!match) return null

            p = match.slice(1) // grab the capture groups minus the pattern
            p.splice(3, 1, _qfile.rndUnique(), _qfile.nextCounter()) // add a fresh UID and counter
            p.unshift(time) // prepend current timestamp -- potentially inaccurate, but non-critical and shortlived
        }

        return {
            arrival: parseInt(p[0]),
            nextAttempt: parseInt(p[1]),
            attempts: parseInt(p[2]),
            pid: parseInt(p[3]),
            uid: p[4],
            counter: parseInt(p[5]),
            host: p[6],
            age: time - parseInt(p[0]),
        }
    },

    platformDOT: platformDot,
}

export default _qfile
export const hostname = _qfile.hostname
