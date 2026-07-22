
// Bridge AUTH requests to SMTP server

export function register () {
    this.inherits('auth/auth_proxy')
    this.loadFlatIni()
}

export function loadFlatIni () {
    this.cfg = this.config.get('smtp_bridge.ini', () => {
        this.loadFlatIni()
    })
}

export function checkPlainPasswd (connection, user, passwd, cb) {
    let { host } = this.cfg.main
    if (this.cfg.main.port) {
        host = `${host}:${this.cfg.main.port}`
    }
    this.tryAuthProxy(connection, host, user, passwd, cb)
}

const plugin = { checkPlainPasswd, loadFlatIni, register }
export default plugin
