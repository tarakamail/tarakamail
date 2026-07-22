import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'

import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
import { spawn } from 'node:child_process'

import fs from 'node:fs'
import path from 'node:path'

import crypto from 'node:crypto'


function ensureState(plugin) {
  plugin.archivesDisabled ??= false
  plugin.re ??= {}
  plugin.re.ct ??= /^([^/]+\/[^;\r\n ]+)/
}

function register() {
  ensureState(this)
  this.loadTmpModule()
  this.loadAttachmentIni()

  this.loadNCompileRe('file', 'attachment.filename.regex')
  this.loadNCompileRe('ctype', 'attachment.ctype.regex')
  this.loadNCompileRe('archive', 'attachment.archive.filename.regex')

  this.registerHook('data_post', 'wait_for_attachment_hooks')
  this.registerHook('data_post', 'check_attachments')
}

function loadTmpModule() {
  ensureState(this)
  try {
    this.tmp = require('tmp')
    this.tmp.setGracefulCleanup()
  } catch (ignore) {
    this.archivesDisabled = true
    this.logwarn(`the 'tmp' module is required to extract filenames from archives`)
  }
}

function loadAttachmentIni() {
  this.cfg = this.config.get('attachment.ini', () => {
    this.loadAttachmentIni()
  })

  this.cfg.timeout = (this.cfg.main.timeout || 30) * 1000

  // repair a mismatch between legacy docs and code
  const extns = this.cfg.archive?.extensions
    ? this.cfg.archive.extensions // new
    : this.cfg.main.archiveExtensions // old code
      ? this.cfg.main.archiveExtensions
      : this.cfg.main.archiveExtns // old docs
        ? this.cfg.main.archiveExtns
        : 'zip tar tgz taz z gz rar 7z'

  this.cfg.archive.exts = this.optionsToObject(extns)

  this.cfg.archive.maxDepth = this.cfg.archive?.maxDepth
    ? this.cfg.archive.maxDepth // new
    : this.cfg.main.archiveMaxDepth // old
      ? this.cfg.main.archiveMaxDepth
      : 5

  // Resource budgets for the recursive extraction.
  this.cfg.archive.maxTotalBytes = parseInt(this.cfg.archive.maxTotalBytes, 10) || 100 * 1024 * 1024
  this.cfg.archive.maxTotalEntries = parseInt(this.cfg.archive.maxTotalEntries, 10) || 1000

  this.loadDisallowedExtns()
}

async function findBsdtarPath() {
  const dirs = ['/bin', '/usr/bin', '/usr/local/bin']
  for (const dir of dirs) {
    try {
      await fs.promises.stat(`${dir}/bsdtar`)
      return dir
    } catch (ignore) {
      // not present in this directory, continue
    }
  }
  throw new Error('bsdtar not found')
}

function hookInitMaster(next) {
  ensureState(this)
  this.findBsdtarPath()
    .then((dir) => {
      this.logdebug(`found bsdtar in ${dir}`)
      this.bsdtarPath = `${dir}/bsdtar`
      next()
    })
    .catch(() => {
      this.archivesDisabled = true
      this.logwarn(`This plugin requires the 'bsdtar' binary to extract filenames from archive files`)
      next()
    })
}

function loadDisallowedExtns() {
  ensureState(this)
  if (!this.cfg.main.disallowedExtensions) return

  const extnList = this.cfg.main.disallowedExtensions
    .replace(/\s+/g, ' ')
    .split(/[;, ]/)
    .map((e) => e.trim())
    .filter(Boolean)
    .join('|')

  if (!this.re) this.re = {}
  this.re.badExtn = new RegExp(`\\.(?:${extnList})$`, 'i')
}

function loadNCompileRe(name, file) {
  ensureState(this)
  const validRe = []

  const tryRe = this.config.get(file, 'list', () => {
    this.loadNCompileRe(name, file)
  })

  for (let r = 0; r < tryRe.length; r++) {
    try {
      const reg = new RegExp(tryRe[r], 'i')
      validRe.push(reg)
    } catch (e) {
      this.logerror(`skipping invalid regexp: /${tryRe[r]}/ (${e})`)
    }
  }

  if (!this.re) this.re = {}
  this.re[name] = validRe
}

function optionsToObject(options) {
  if (!options) return false

  const res = {}
  for (const opt of options.toLowerCase().replace(/\s+/g, ' ').split(/[;, ]/)) {
    if (!opt) continue
    res[opt.trim()] = true
  }

  if (Object.keys(res).length) return res
  return false
}

async function timedOutSpawn(plugin, connection, cmdPath, args, env, pipeStdoutWs, ctx) {
  connection.logdebug(plugin, `running "${cmdPath} ${args.join(' ')}"`)

  return new Promise(function (resolve, reject) {
    let output = ''
    const p = spawn(cmdPath, args, env)

    // Start timer
    let timeout = false
    const timer = setTimeout(() => {
      timeout = ctx.timeouted = true
      p.kill()

      reject(`command "${cmdPath} ${args}" timed out`)
    }, plugin.cfg.timeout)

    if (pipeStdoutWs) {
      p.stdout.pipe(pipeStdoutWs)
    } else {
      p.stdout.on('data', (data) => (output += data))
    }

    p.stderr.on('data', (data) => {
      if (String(data).includes('Incorrect passphrase')) {
        ctx.encrypted = true
      }
      connection.logdebug(plugin, `"${cmdPath} ${args.join(' ')}": ${data}`)
    })

    p.on('exit', (code, signal) => {
      if (timeout) return
      clearTimeout(timer)

      if (code && code > 0) {
        return reject(`"${cmdPath} ${args.join(' ')}" returned error code: ${code}`)
      }

      if (signal) {
        return reject(`"${cmdPath} ${args.join(' ')}" terminated by signal: ${signal}`)
      }

      resolve(output)
    })
  })
}

function createTmp() {
  ensureState(this)
  return new Promise((resolve, reject) => {
    this.tmp.file((err, tmpfile, fd) => {
      if (err) return reject(err)
      resolve({ name: tmpfile, fd })
    })
  })
}

async function unpackArchive(plugin, connection, inFile, file, ctx) {
  const t = await this.createTmp()
  ctx.tmpfiles.push([t.fd, t.name])

  connection.logdebug(plugin, `created tmp file: ${t.name} (fd=${t.fd}) for file ${file}`)

  const tws = fs.createWriteStream(t.name)
  try {
    await this.timedOutSpawn(
      plugin,
      connection,
      plugin.bsdtarPath,
      ['-Oxf', inFile, `--include=${file}`, '--passphrase', 'deliberately_invalid'],
      { cwd: '/tmp', env: { LANG: 'C' } },
      tws,
      ctx,
    )
  } catch (e) {
    connection.logdebug(plugin, e)
  }
  return t
}

async function listArchive(plugin, connection, inFile, ctx) {
  try {
    const lines = await this.timedOutSpawn(
      plugin,
      connection,
      plugin.bsdtarPath,
      ['-tf', inFile, '--passphrase', 'deliberately_invalid'],
      { cwd: '/tmp', env: { LANG: 'C' } },
      null,
      ctx,
    )
    return String(lines)
      .split(/\r?\n/)
      .filter((fl) => fl)
  } catch (e) {
    connection.logdebug(plugin, e)
    return []
  }
}

function deleteTempFiles(plugin, connection, ctx) {
  for (const [fd, name] of ctx.tmpfiles) {
    fs.close(fd, () => {
      connection.logdebug(plugin, `closed fd: ${fd}`)
      fs.unlink(name, () => {
        connection.logdebug(plugin, `deleted tempfile: ${name}`)
      })
    })
  }
}

async function processFile(plugin, connection, inFile, prefix, file, depth, ctx) {
  let result = [(prefix ? `${prefix}/` : '') + file]

  connection.logdebug(plugin, `found file: ${prefix ? `${prefix}/` : ''}${file} depth=${depth}`)

  if (!plugin.isArchive(path.extname(file.toLowerCase()))) {
    return result
  }

  connection.logdebug(plugin, `need to extract file: ${prefix ? `${prefix}/` : ''}${file}`)

  const t = await this.unpackArchive(plugin, connection, inFile, file, ctx)

  // Account for decompressed bytes before recursing — short-circuit if
  // the cumulative size has crossed the budget. The extraction itself
  // already happened (timedOutSpawn → bsdtar), so this is a stop-the-
  // recursion guard rather than a stop-the-write guard.
  try {
    const stat = await fs.promises.stat(t.name)
    ctx.totalBytes = (ctx.totalBytes || 0) + stat.size
    if (ctx.totalBytes > plugin.cfg.archive.maxTotalBytes) {
      ctx.bytesExceeded = true
      return result
    }
  } catch (ignore) {
    // tmpfile vanished or couldn't be stat'd — skip the budget check
  }

  try {
    result = result.concat(
      await this.listFiles(plugin, connection, t.name, (prefix ? `${prefix}/` : '') + file, depth + 1, ctx),
    )
  } catch (e) {
    connection.logdebug(plugin, e)
  }

  return result
}

async function listFiles(plugin, connection, inFile, prefix, depth, ctx) {
  const result = []
  depth = depth || 0

  if (ctx.timeouted) {
    connection.logdebug(
      plugin,
      `already timeouted, not going to process ${prefix ? `${prefix}/` : ''}${inFile}`,
    )
    return result
  }

  if (ctx.bytesExceeded || ctx.entriesExceeded) return result

  if (depth >= plugin.cfg.archive.maxDepth) {
    ctx.depthExceeded = true
    connection.logdebug(plugin, `hit maximum depth with ${prefix ? `${prefix}/` : ''}${inFile}`)
    return result
  }

  const fls = await this.listArchive(plugin, connection, inFile, ctx)

  // Cap the cumulative entry count across all nested archives.
  ctx.totalEntries = (ctx.totalEntries || 0) + fls.length
  if (ctx.totalEntries > plugin.cfg.archive.maxTotalEntries) {
    ctx.entriesExceeded = true
    connection.logdebug(plugin, `archive entry count exceeded with ${prefix ? `${prefix}/` : ''}${inFile}`)
    return result
  }

  await Promise.all(
    fls.map(async (file) => {
      const output = await this.processFile(plugin, connection, inFile, prefix, file, depth, ctx)
      result.push(...output)
    }),
  )

  connection.loginfo(
    plugin,
    `finish (${prefix ? `${prefix}/` : ''}${inFile}): count=${result.length} depth=${depth}`,
  )
  return result
}

async function unarchiveRecursive(connection, f, archiveFileName) {
  if (this.archivesDisabled) {
    connection.logdebug(this, 'archive support disabled')
    return []
  }

  const ctx = {
    tmpfiles: [],
    timeouted: false,
    encrypted: false,
    depthExceeded: false,
    bytesExceeded: false,
    entriesExceeded: false,
    totalBytes: 0,
    totalEntries: 0,
  }

  const timeout = setTimeout(() => {
    ctx.timeouted = true
  }, this.cfg.timeout)

  let files
  try {
    files = await this.listFiles(this, connection, f, archiveFileName, 0, ctx)
  } finally {
    clearTimeout(timeout)
    this.deleteTempFiles(this, connection, ctx)
  }

  if (ctx.timeouted) {
    const err = new Error('archive extraction timeouted')
    err.files = files
    throw err
  } else if (ctx.bytesExceeded) {
    const err = new Error('archive total bytes exceeded')
    err.files = files
    throw err
  } else if (ctx.entriesExceeded) {
    const err = new Error('archive total entries exceeded')
    err.files = files
    throw err
  } else if (ctx.depthExceeded) {
    const err = new Error('maximum archive depth exceeded')
    err.files = files
    throw err
  } else if (ctx.encrypted) {
    const err = new Error('archive encrypted')
    err.files = files
    throw err
  }

  return files
}

function computeAndLogMd5sum(connection, ctype, filename, stream) {
  const plugin = this
  const md5 = crypto.createHash('md5')
  let bytes = 0

  stream.on('data', (data) => {
    md5.update(data)
    bytes += data.length
  })

  stream.once('end', () => {
    stream.pause()

    const digest = md5.digest('hex') || ''
    const ct = plugin.contentType(connection, ctype)

    connection.transaction.notes.attachments.push({
      ctype: ct,
      filename,
      extension: plugin.fileExtension(filename),
      md5: digest,
    })

    connection.transaction.results.push(plugin, {
      attach: {
        file: filename,
        ctype: ct,
        md5: digest,
        bytes,
      },
      emit: true,
    })
    connection.loginfo(plugin, `file="${filename}" ctype="${ctype}" md5=${digest} bytes=${bytes}`)
  })
}

function fileExtension(filename) {
  if (!filename) return ''

  const extMatch = filename.match(/\.([^. ]+)$/)
  if (!extMatch || !extMatch[1]) return ''

  return extMatch[1].toLowerCase()
}

function contentType(connection, ctype) {
  const plugin = this
  ensureState(plugin)

  const ctMatch = ctype.match(plugin.re.ct)
  if (!ctMatch || !ctMatch[1]) return 'unknown/unknown'

  connection.logdebug(plugin, `found content type: ${ctMatch[1]}`)
  connection.transaction.notes.attachmentCtypes.push(ctMatch[1])
  return ctMatch[1].toLowerCase()
}

function isArchive(fileExt) {
  // check with and without the dot prefixed
  const exts = this.cfg?.archive?.exts ?? false
  if (!exts) return false
  if (exts[fileExt]) return true
  if (fileExt && fileExt[0] === '.' && exts[fileExt.substring(1)]) return true
  return false
}

function startAttachment(connection, ctype, filename, body, stream) {
  const plugin = this
  const txn = connection?.transaction

  function next() {
    if (txn?.notes?.attachmentNext && txn.notes.attachmentCount === 0) {
      return txn.notes.attachmentNext()
    }
  }

  let fileExt = '.unknown'

  if (filename) {
    fileExt = plugin.fileExtension(filename)
    txn.notes.attachmentFiles.push(filename)
  }

  plugin.computeAndLogMd5sum(connection, ctype, filename, stream)

  if (!filename) return

  connection.logdebug(plugin, `found attachment file: ${filename}`)
  // See if filename extension matches archive extension list
  if (plugin.archivesDisabled || !plugin.isArchive(fileExt)) return

  connection.logdebug(plugin, `found ${fileExt} on archive list`)
  txn.notes.attachmentCount++

  stream.connection = connection
  stream.pause()

  plugin.tmp.file((err, fn, fd) => {
    function cleanup() {
      fs.close(fd, () => {
        connection.logdebug(plugin, `closed fd: ${fd}`)
        fs.unlink(fn, () => {
          connection.logdebug(plugin, `unlinked: ${fn}`)
        })
      })
      stream.resume()
    }
    if (err) {
      txn.notes.attachmentResult = [DENYSOFT, err.message]
      connection.logerror(plugin, `Error writing tempfile: ${err.message}`)
      txn.notes.attachmentCount--
      cleanup()
      stream.resume()
      return next()
    }
    connection.logdebug(plugin, `Got tmpfile: attachment="${filename}" tmpfile="${fn}" fd=${fd}`)

    const ws = fs.createWriteStream(fn)
    stream.pipe(ws)
    stream.resume()

    ws.on('error', (error) => {
      txn.notes.attachmentCount--
      txn.notes.attachmentResult = [DENYSOFT, error.message]
      connection.logerror(plugin, `stream error: ${error.message}`)
      cleanup()
      next()
    })

    ws.on('close', () => {
      connection.logdebug(plugin, 'end of stream reached')
      connection.pause()
      plugin
        .unarchiveRecursive(connection, fn, filename)
        .then((files) => {
          txn.notes.attachmentCount--
          cleanup()
          txn.notes.attachmentArchiveFiles = txn.notes.attachmentArchiveFiles.concat(files)
          connection.resume()
          next()
        })
        .catch((error) => {
          txn.notes.attachmentCount--
          cleanup()
          connection.logerror(plugin, error.message)
          if (error.message === 'maximum archive depth exceeded') {
            txn.notes.attachmentResult = [
              DENY,
              'Message contains nested archives exceeding the maximum depth',
            ]
          } else if (error.message === 'archive total bytes exceeded') {
            txn.notes.attachmentResult = [
              DENY,
              'Message contains an archive whose decompressed size exceeds the limit',
            ]
          } else if (error.message === 'archive total entries exceeded') {
            txn.notes.attachmentResult = [
              DENY,
              'Message contains an archive whose entry count exceeds the limit',
            ]
          } else if (/Encrypted file is unsupported/i.test(error.message)) {
            if (!plugin.cfg.main.allowEncryptedArchives) {
              txn.notes.attachmentResult = [DENY, 'Message contains encrypted archive']
            }
          } else if (/Mac metadata is too large/i.test(error.message)) {
            // Skip this error
          } else {
            if (!connection.relaying) {
              txn.notes.attachmentResult = [DENYSOFT, 'Error unpacking archive']
            }
          }

          const files = error.files || []
          txn.notes.attachmentArchiveFiles = txn.notes.attachmentArchiveFiles.concat(files)
          connection.resume()
          next()
        })
    })
  })
}

function hookData(next, connection) {
  if (!connection?.transaction) return next()
  const txn = connection?.transaction

  txn.parseBody = 1
  txn.notes.attachmentCount = 0
  txn.notes.attachments = []
  txn.notes.attachmentCtypes = []
  txn.notes.attachmentFiles = []
  txn.notes.attachmentArchiveFiles = []
  txn.attachmentHooks((ctype, filename, body, stream) => {
    this.startAttachment(connection, ctype, filename, body, stream)
  })
  next()
}

function disallowedExtensions(txn) {
  ensureState(this)
  if (!this.re.badExtn) return false

  let bad = false
  for (const items of [txn.notes.attachmentFiles, txn.notes.attachmentArchiveFiles]) {
    if (bad) continue
    if (!items || !Array.isArray(items)) continue
    for (const extn of items) {
      if (!this.re.badExtn.test(extn)) continue
      bad = extn.split('.').slice(0).pop()
      break
    }
  }

  return bad
}

// Walk every node in a MIME tree and push each part's Content-Type
// (as captured by `re.ct`) into `out`.
function collectCtypes(connection, body, out) {
  ensureState(this)
  if (!body) return
  const ct = body.header && this.re.ct.exec(body.header.get('content-type'))
  if (ct) {
    connection.logdebug(this, `found content type: ${ct[1]}`)
    out.push(ct[1])
  }
  if (body.children) {
    for (const child of body.children) this.collectCtypes(connection, child, out)
  }
}

function checkAttachments(next, connection) {
  const txn = connection?.transaction
  if (!txn) return next()

  // Check for any stored errors from the attachment hooks
  if (txn.notes.attachmentResult) {
    const result = txn.notes.attachmentResult
    return next(result[0], result[1])
  }

  const ctypes = txn.notes.attachmentCtypes

  // Walk the full MIME tree (body + all nested children).
  this.collectCtypes(connection, txn.body, ctypes)

  const badExtn = this.disallowedExtensions(txn)
  if (badExtn) {
    return next(DENY, `Message contains disallowed file extension (${badExtn})`)
  }

  const ctypesResult = this.checkItemsAgainstRegexps(ctypes, this.re.ctype)
  if (ctypesResult) {
    connection.loginfo(this, `match ctype="${ctypesResult[0]}" regexp=/${ctypesResult[1]}/`)
    return next(DENY, `Message contains unacceptable content type (${ctypesResult[0]})`)
  }

  const files = txn.notes.attachmentFiles
  const filesResult = this.checkItemsAgainstRegexps(files, this.re.file)
  if (filesResult) {
    connection.loginfo(this, `match file="${filesResult[0]}" regexp=/${filesResult[1]}/`)
    return next(DENY, `Message contains unacceptable attachment (${filesResult[0]})`)
  }

  const archiveFiles = txn.notes.attachmentArchiveFiles
  const archivesResult = this.checkItemsAgainstRegexps(archiveFiles, this.re.archive)
  if (archivesResult) {
    connection.loginfo(this, `match file="${archivesResult[0]}" regexp=/${archivesResult[1]}/`)
    return next(DENY, `Message contains unacceptable attachment (${archivesResult[0]})`)
  }

  next()
}

function checkItemsAgainstRegexps(items, regexps) {
  if (!Array.isArray(regexps) || !Array.isArray(items)) return false
  if (!regexps?.length || !items?.length) return false

  for (const re of regexps) {
    for (const item of items) {
      if (re.test(item)) return [item, re]
    }
  }
  return false
}

let waitForAttachmentHooks = (next, connection) => {
  if (connection?.transaction?.notes?.attachmentCount > 0) {
    connection.transaction.notes.attachmentNext = next
  } else {
    next()
  }
}

const hookInitChild = hookInitMaster

export { checkAttachments, checkItemsAgainstRegexps, collectCtypes, computeAndLogMd5sum, contentType, createTmp, deleteTempFiles, disallowedExtensions, fileExtension, findBsdtarPath, hookData, hookInitChild, hookInitMaster, isArchive, listArchive, listFiles, loadAttachmentIni, loadDisallowedExtns, loadNCompileRe, loadTmpModule, optionsToObject, processFile, register, startAttachment, timedOutSpawn, unarchiveRecursive, unpackArchive, waitForAttachmentHooks }

const plugin = { checkAttachments, checkItemsAgainstRegexps, collectCtypes, computeAndLogMd5sum, contentType, createTmp, deleteTempFiles, disallowedExtensions, fileExtension, findBsdtarPath, hookData, hookInitChild, hookInitMaster, isArchive, listArchive, listFiles, loadAttachmentIni, loadDisallowedExtns, loadNCompileRe, loadTmpModule, optionsToObject, processFile, register, startAttachment, timedOutSpawn, unarchiveRecursive, unpackArchive, waitForAttachmentHooks }
export default plugin
