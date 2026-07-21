import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/constants'

import net from 'node:net'

// Auth against vpopmaild


export function register () {
    this.inherits('auth/auth_base')
    this.blankout_password = true

    this.load_vpopmaild_ini()

    if (this.cfg.main.constrain_sender) {
        this.register_hook('mail', 'constrain_sender')
    }
}

export function load_vpopmaild_ini () {
    this.cfg = this.config.get(
        'auth_vpopmaild.ini',
        {
            booleans: ['+main.constrain_sender'],
        },
        () => {
            this.load_vpopmaild_ini()
        },
    )
}

export function hook_capabilities (next, connection) {
    if (!connection.tls.enabled) return next()

    const methods = ['PLAIN', 'LOGIN']
    if (this.cfg.main.sysadmin) methods.push('CRAM-MD5')

    connection.capabilities.push(`AUTH ${methods.join(' ')}`)
    connection.notes.allowed_auth_methods = methods

    next()
}

export function check_plain_passwd (connection, user, passwd, cb) {
    let chunk_count = 0
    let auth_success = false

    const socket = this.get_vpopmaild_socket(user)
    socket.setEncoding('utf8')

    socket.on('data', (chunk) => {
        chunk_count++
        if (chunk_count === 1) {
            if (/^\+OK/.test(chunk)) {
                socket.write(`slogin ${user} ${passwd}\n\r`)
                return
            }
            socket.end()
        }
        if (chunk_count === 2) {
            if (/^\+OK/.test(chunk)) {
                // slogin reply
                auth_success = true
                socket.write('quit\n\r')
            }
            socket.end() // disconnect
        }
    })

    socket.on('end', () => {
        connection.loginfo(this, `AUTH user="${user}" success=${auth_success}`)
        cb(auth_success)
    })
}

export function get_sock_opts (user) {
    this.sock_opts = {
        port: 89,
        host: '127.0.0.1',
        sysadmin: undefined,
    }

    const domain = user.split('@')[1]
    let sect = this.cfg.main
    if (domain && this.cfg[domain]) sect = this.cfg[domain]

    if (sect.port) this.sock_opts.port = sect.port
    if (sect.host) this.sock_opts.host = sect.host
    if (sect.sysadmin) this.sock_opts.sysadmin = sect.sysadmin

    this.logdebug(`sock: ${this.sock_opts.host}:${this.sock_opts.port}`)
    return this.sock_opts
}

export function get_vpopmaild_socket (user) {
    this.get_sock_opts(user)

    const socket = new net.Socket()
    socket.connect(this.sock_opts.port, this.sock_opts.host)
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

export function get_plain_passwd (user, connection, cb) {
    const socket = this.get_vpopmaild_socket(user)
    if (!this.sock_opts.sysadmin) {
        this.logerror('missing sysadmin credentials')
        return cb(null)
    }

    const sys = this.sock_opts.sysadmin.split(':')
    let plain_pass = null
    let chunk_count = 0

    socket.on('data', (chunk) => {
        chunk_count++
        this.logdebug(`${chunk_count}\t${chunk}`)
        if (chunk_count === 1) {
            if (/^\+OK/.test(chunk)) {
                socket.write(`slogin ${sys[0]} ${sys[1]}\n\r`)
                return
            }
            this.logerror('no ok to start')
            socket.end() // disconnect
        }
        // slogin reply
        if (chunk_count === 2) {
            if (/^\+OK/.test(chunk)) {
                this.logdebug('login success, getting user info')
                socket.write(`user_info ${user}\n\r`)
                return
            }
            this.logerror('syadmin login failed')
            socket.end() // disconnect
        }
        if (chunk_count > 2) {
            if (/^-ERR/.test(chunk)) {
                this.lognotice(`get_plain failed: ${chunk}`)
                socket.end() // disconnect
                return
            }
            if (!/clear_text_password/.test(chunk)) {
                return // pass might be in the next chunk
            }
            const pass = chunk.match(/clear_text_password\s(\S+)\s/)
            plain_pass = pass[1]
            socket.write('quit\n\r')
        }
    })
    socket.on('end', () => {
        cb(plain_pass ? plain_pass.toString() : plain_pass)
    })
}

const plugin = { check_plain_passwd, get_plain_passwd, get_sock_opts, get_vpopmaild_socket, hook_capabilities, load_vpopmaild_ini, register }
export default plugin
