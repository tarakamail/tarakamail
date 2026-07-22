import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'

import net from 'node:net'

// Auth against vpopmaild


export function register () {
    this.inherits('auth/auth_base')
    this.blankoutPassword = true

    this.loadVpopmaildIni()

    if (this.cfg.main.constrainSender) {
        this.registerHook('mail', 'constrain_sender')
    }
}

export function loadVpopmaildIni () {
    this.cfg = this.config.get(
        'auth_vpopmaild.ini',
        {
            booleans: ['+main.constrain_sender'],
        },
        () => {
            this.loadVpopmaildIni()
        },
    )
}

export function hookCapabilities (next, connection) {
    if (!connection.tls.enabled) return next()

    const methods = ['PLAIN', 'LOGIN']
    if (this.cfg.main.sysadmin) methods.push('CRAM-MD5')

    connection.capabilities.push(`AUTH ${methods.join(' ')}`)
    connection.notes.allowedAuthMethods = methods

    next()
}

export function checkPlainPasswd (connection, user, passwd, cb) {
    let chunkCount = 0
    let authSuccess = false

    const socket = this.getVpopmaildSocket(user)
    socket.setEncoding('utf8')

    socket.on('data', (chunk) => {
        chunkCount++
        if (chunkCount === 1) {
            if (/^\+OK/.test(chunk)) {
                socket.write(`slogin ${user} ${passwd}\n\r`)
                return
            }
            socket.end()
        }
        if (chunkCount === 2) {
            if (/^\+OK/.test(chunk)) {
                // slogin reply
                authSuccess = true
                socket.write('quit\n\r')
            }
            socket.end() // disconnect
        }
    })

    socket.on('end', () => {
        connection.loginfo(this, `AUTH user="${user}" success=${authSuccess}`)
        cb(authSuccess)
    })
}

export function getSockOpts (user) {
    this.sockOpts = {
        port: 89,
        host: '127.0.0.1',
        sysadmin: undefined,
    }

    const domain = user.split('@')[1]
    let sect = this.cfg.main
    if (domain && this.cfg[domain]) sect = this.cfg[domain]

    if (sect.port) this.sockOpts.port = sect.port
    if (sect.host) this.sockOpts.host = sect.host
    if (sect.sysadmin) this.sockOpts.sysadmin = sect.sysadmin

    this.logdebug(`sock: ${this.sockOpts.host}:${this.sockOpts.port}`)
    return this.sockOpts
}

export function getVpopmaildSocket (user) {
    this.getSockOpts(user)

    const socket = new net.Socket()
    socket.connect(this.sockOpts.port, this.sockOpts.host)
    socket.setTimeout(300 * 1000)
    socket.setEncoding('utf8')

    socket.on('timeout', () => {
        this.logerror('vpopmaild connection timed out')
        socket.end()
    })
    socket.on('error', (err) => {
        this.logerror(`vpopmaild connection failed: ${err}`)
        socket.end()
    })
    socket.on('connect', () => {
        this.logdebug('vpopmail connected')
    })
    return socket
}

export function getPlainPasswd (user, connection, cb) {
    const socket = this.getVpopmaildSocket(user)
    if (!this.sockOpts.sysadmin) {
        this.logerror('missing sysadmin credentials')
        return cb(null)
    }

    const sys = this.sockOpts.sysadmin.split(':')
    let plainPass = null
    let chunkCount = 0

    socket.on('data', (chunk) => {
        chunkCount++
        this.logdebug(`${chunkCount}\t${chunk}`)
        if (chunkCount === 1) {
            if (/^\+OK/.test(chunk)) {
                socket.write(`slogin ${sys[0]} ${sys[1]}\n\r`)
                return
            }
            this.logerror('no ok to start')
            socket.end() // disconnect
        }
        // slogin reply
        if (chunkCount === 2) {
            if (/^\+OK/.test(chunk)) {
                this.logdebug('login success, getting user info')
                socket.write(`user_info ${user}\n\r`)
                return
            }
            this.logerror('syadmin login failed')
            socket.end() // disconnect
        }
        if (chunkCount > 2) {
            if (/^-ERR/.test(chunk)) {
                this.lognotice(`get_plain failed: ${chunk}`)
                socket.end() // disconnect
                return
            }
            if (!/clearTextPassword/.test(chunk)) {
                return // pass might be in the next chunk
            }
            const pass = chunk.match(/clearTextPassword\s(\S+)\s/)
            plainPass = pass[1]
            socket.write('quit\n\r')
        }
    })
    socket.on('end', () => {
        cb(plainPass ? plainPass.toString() : plainPass)
    })
}

const plugin = { checkPlainPasswd, getPlainPasswd, getSockOpts, getVpopmaildSocket, hookCapabilities, loadVpopmaildIni, register }
export default plugin
