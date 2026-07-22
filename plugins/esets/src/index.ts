import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'

import fs from 'node:fs'
import path from 'node:path'
import childProcess from 'node:child_process'
// esets



const esetsCli = '/opt/eset/esets/bin/esets_cli'
const esetsTimeoutMs = 30 * 1000
const virusRe = /virus="([^"]+)"/

function register() {
  this.loadEsetsIni()
}

function loadEsetsIni() {
  this.cfg = this.config.get('esets.ini', () => {
    this.loadEsetsIni()
  })
}

// Decision-only: given the exit/stdout/stderr from esets_cli, return what the
// hook should do. Pure so it can be unit-tested without spawning a process.
//   exit 0           -> CONT (clean)
//   exit 2 or 3      -> DENY  (virus found)
//   anything else    -> DENYSOFT (scanner error / timeout)
function interpretEsetsExit(error, stdout, stderr) {
  const exitCode = error ? Number(error.code) : 0

  if (Number.isNaN(exitCode) || exitCode < 0) {
    // non-numeric (ETIMEDOUT, ENOENT, ...) — treat as scanner failure
    const errMsg = (stdout || stderr || String(error?.message || 'UNKNOWN'))
      .replaceAll('\n', ' ')
      .trim()
    return { rc: DENYSOFT, msg: 'Virus scanner error', exitCode, errMsg }
  }

  if (exitCode === 0) return { rc: undefined, exitCode }

  if (exitCode > 1 && exitCode < 4) {
    const m = virusRe.exec(stdout || '')
    const virus = m ? m[1] : 'UNKNOWN'
    return {
      rc: DENY,
      msg: `Message is infected with ${virus}`,
      virus,
      exitCode,
    }
  }

  const errMsg = (stdout || stderr || 'UNKNOWN').replaceAll('\n', ' ').trim()
  return { rc: DENYSOFT, msg: 'Virus scanner error', exitCode, errMsg }
}

function hookDataPost(next, connection) {
  const plugin = this
  // path.join normalizes tmpdir; tmpfile is passed to execFile as an arg
  // element (not interpolated into a shell command) so shell metacharacters
  // in tmpdir cannot reach the shell parser.
  const tmpdir = this.cfg.main?.tmpdir || '/tmp'
  const tmpfile = path.join(tmpdir, `${connection?.transaction?.uuid}.esets`)
  const ws = fs.createWriteStream(tmpfile)

  let finished = false
  function finish(rc, msg) {
    if (finished) return
    finished = true
    fs.unlink(tmpfile, () => {})
    if (rc === undefined && msg === undefined) return next()
    next(rc, msg)
  }

  ws.once('error', (err) => {
    connection.logerror(plugin, `Error writing temporary file: ${err.message}`)
    finish()
  })

  ws.once('close', () => {
    if (finished) return
    const startTime = Date.now()
    childProcess.execFile(
      esetsCli,
      [tmpfile],
      {
        encoding: 'utf8',
        timeout: esetsTimeoutMs,
        env: { ...plugin.environment, LANG: 'C' },
      },
      (error, stdout, stderr) => {
        const elapsed = Date.now() - startTime

        for (const channel of [stdout, stderr]) {
          if (!channel) continue
          for (const line of channel.split('\n')) {
            if (line) connection.logdebug(plugin, `recv: ${line}`)
          }
        }

        const r = plugin.interpretEsetsExit(error, stdout, stderr)
        const summary = r.virus
          ? ` virus="${r.virus}"`
          : r.errMsg
            ? ` error="${r.errMsg}"`
            : ''
        connection.loginfo(
          plugin,
          `elapsed=${elapsed}ms code=${r.exitCode}${summary}`,
        )

        finish(r.rc, r.msg)
      },
    )
  })

  connection.transaction.messageStream.pipe(ws)
}

export { hookDataPost, interpretEsetsExit, loadEsetsIni, register }

const plugin = { hookDataPost, interpretEsetsExit, loadEsetsIni, register }
export default plugin
