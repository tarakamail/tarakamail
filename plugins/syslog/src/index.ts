import constants from '@tarakamail/core/constants'
import modernSyslog from 'modern-syslog'
import utils from '@tarakamail/core/utils'



function register() {
  this.syslogModule ??= modernSyslog
  this.loadSyslogIni()
  this.initSyslog()
  this.registerHook('log', 'syslog')
}

function initSyslog() {
  const syslog = this.syslogModule
  let options = 0
  for (const opt of ['pid', 'odelay', 'cons', 'ndelay', 'nowait']) {
    if (this.cfg.general[opt]) options |= syslog[`LOG_${opt.toUpperCase()}`]
  }
  const name = this.cfg.general.name || 'haraka'
  const facility = this.cfg.general.facility?.toUpperCase() || 'MAIL'
  syslog.init(name, options, syslog[`LOG_${facility}`] ?? syslog.LOG_MAIL)
}

function loadSyslogIni() {
  this.cfg = this.config.get(
    'syslog.ini',
    {
      booleans: [
        '+general.pid',
        '+general.odelay',
        '-general.cons',
        '-general.ndelay',
        '-general.nowait',
        '-general.always_ok',
      ],
    },
    () => {
      this.loadSyslogIni()
      // skip on the initial call from register()
      if (this.hooks?.log) this.initSyslog()
    },
  )

  if (!this.cfg.general) this.cfg.general = {}
}

function syslog(next, logger, log) {
  const syslog = this.syslogModule
  const data = utils.sanitize(log.data, { replacement: ' ', keepTab: true })
  switch (log.level.toUpperCase()) {
    case 'INFO':
      syslog.log(syslog.LOG_INFO, data)
      break
    case 'NOTICE':
      syslog.log(syslog.LOG_NOTICE, data)
      break
    case 'WARN':
      syslog.log(syslog.LOG_WARNING, data)
      break
    case 'ERROR':
      syslog.log(syslog.LOG_ERR, data)
      break
    case 'CRIT':
      syslog.log(syslog.LOG_CRIT, data)
      break
    case 'ALERT':
      syslog.log(syslog.LOG_ALERT, data)
      break
    case 'EMERG':
      syslog.log(syslog.LOG_EMERG, data)
      break
    case 'DATA':
    case 'PROTOCOL':
    case 'DEBUG':
      syslog.log(syslog.LOG_DEBUG, data)
      break
    default:
      syslog.log(syslog.LOG_DEBUG, data)
  }

  if (this.cfg.general.alwaysOk) {
    next(constants.OK)
    return
  }
  next()
}

export { initSyslog, loadSyslogIni, register, syslog }

const plugin = { initSyslog, loadSyslogIni, register, syslog }
export default plugin
