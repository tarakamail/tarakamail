
// Bridge AUTH requests to SMTP server

export function register () {
    this.inherits('auth/auth_proxy')
    this.load_flat_ini()
}

export function load_flat_ini () {
    this.cfg = this.config.get('smtp_bridge.ini', () => {
        this.load_flat_ini()
    })
}

export function check_plain_passwd (connection, user, passwd, cb) {
    let { host } = this.cfg.main
    if (this.cfg.main.port) {
        host = `${host}:${this.cfg.main.port}`
    }
    this.try_auth_proxy(connection, host, user, passwd, cb)
}

const plugin = { check_plain_passwd, load_flat_ini, register }
export default plugin
