import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const moduleDir = fileURLToPath(new URL('.', import.meta.url))
import { fileURLToPath } from 'node:url'
import { describe, it, beforeEach } from 'vitest'

import { makePlugin, makeConnection } from '@tarakamail/test-fixtures'

    import { PassThrough } from 'stream'

import assert from 'node:assert'
import fs from 'fs'
import path from 'path'
  import constants from '@tarakamail/core/constants'



const attach = makePlugin('index')

let plugin, connection, directory

const _setUp = () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
  plugin = makePlugin('attachment', { register: false })
  plugin.cfg = {}
  plugin.cfg.timeout = 10

  connection = makeConnection({ withTxn: true })

  connection.logdebug = function (where, message) {
    if (process.env.DEBUG) console.log(message)
  }
  connection.loginfo = function (where, message) {
    console.log(message)
  }

  directory = path.resolve(moduleDir, 'fixtures')

  // finds bsdtar
  plugin.register()
  plugin.hookInitMaster(done)

})

describe('options_to_object', () => {
  it('converts string to object', () => {
    const expected = { gz: true, zip: true }
    assert.deepEqual(expected, attach.optionsToObject('gz zip'))
    assert.deepEqual(expected, attach.optionsToObject('gz,zip'))
    assert.deepEqual(expected, attach.optionsToObject(' gz , zip '))
  })
})

describe('options_to_object regression', () => {
  it('should split on all whitespace, not just the first', () => {
    const input = 'zip   gz   rar'
    const result = attach.optionsToObject(input)
    assert.deepEqual(result, { zip: true, gz: true, rar: true })
  })
})

describe('load_disallowed_extns', () => {
  it('loads comma separated options', () => {
    attach.cfg = { main: { disallowedExtensions: 'exe,scr' } }
    attach.loadDisallowedExtns()

    assert.ok(attach.re.badExtn)
    assert.ok(attach.re.badExtn.test('bad.scr'))
  })

  it('loads space separated options', () => {
    attach.cfg = { main: { disallowedExtensions: 'dll tnef' } }
    attach.loadDisallowedExtns()
    assert.ok(attach.re.badExtn)
    assert.ok(attach.re.badExtn.test('bad.dll'))
  })
})

describe('file_extension', () => {
  it('returns a file extension from a filename', () => {
    assert.equal('ext', attach.fileExtension('file.ext'))
  })

  it('returns empty string for no extension', () => {
    assert.equal('', attach.fileExtension('file'))
  })
})

describe('disallowed_extensions', () => {
  it('blocks filename extensions in attachment_files', () => {
    attach.cfg = { main: { disallowedExtensions: 'exe;scr' } }
    attach.loadDisallowedExtns()

    const connection = makeConnection({ withTxn: true })
    const txn = connection.transaction

    txn.notes.attachmentFiles = ['naughty.exe']
    assert.equal('exe', attach.disallowedExtensions(txn))

    txn.notes.attachmentFiles = ['good.pdf', 'naughty.exe']
    assert.equal('exe', attach.disallowedExtensions(txn))
  })

  it('blocks filename extensions in archive_files', () => {
    attach.cfg = { main: { disallowedExtensions: 'dll tnef' } }
    attach.loadDisallowedExtns()

    const connection = makeConnection({ withTxn: true })
    const txn = connection.transaction
    txn.notes.attachment = {}

    txn.notes.attachmentArchiveFiles = ['icky.tnef']
    assert.equal('tnef', attach.disallowedExtensions(txn))

    txn.notes.attachmentArchiveFiles = ['good.pdf', 'naughty.dll']
    assert.equal('dll', attach.disallowedExtensions(txn))

    txn.notes.attachmentArchiveFiles = ['good.pdf', 'better.png']
    assert.equal(false, attach.disallowedExtensions(txn))
  })
})

describe('load_n_compile_re', () => {
  it('loads regex lines from file, compiles to array', () => {
    attach.loadNCompileRe('test', 'attachment.filename.regex')
    assert.ok(attach.re.test)
    assert.ok(attach.re.test[0].test('foo.exe'))
  })
})

describe('check_items_against_regexps', () => {
  it('positive', () => {
    attach.loadNCompileRe('test', 'attachment.filename.regex')

    assert.ok(attach.checkItemsAgainstRegexps(['file.exe'], attach.re.test))
    assert.ok(attach.checkItemsAgainstRegexps(['fine.pdf', 'awful.exe'], attach.re.test))
  })

  it('negative', () => {
    attach.loadNCompileRe('test', 'attachment.filename.regex')

    assert.ok(!attach.checkItemsAgainstRegexps(['file.png'], attach.re.test))
    assert.ok(!attach.checkItemsAgainstRegexps(['fine.pdf', 'godiva.chocolate'], attach.re.test))
  })
})

describe('isArchive', () => {
  it('zip', () => {
    attach.loadAttachmentIni()
    // console.log(attach.cfg.archive);
    assert.equal(true, attach.isArchive('.zip'))
    assert.equal(true, attach.isArchive('zip'))
  })

  it('png', () => {
    attach.loadAttachmentIni()
    assert.equal(false, attach.isArchive('.png'))
    assert.equal(false, attach.isArchive('png'))
  })

  it('returns false for undefined archive config', () => {
    const plugin = makePlugin('attachment', { register: false })
    plugin.cfg = { archive: { exts: {} } }
    assert.equal(plugin.isArchive('foo'), false)
  })

  it('returns true for extension in exts', () => {
    const plugin = makePlugin('attachment', { register: false })
    plugin.cfg = { archive: { exts: { zip: true } } }
    assert.equal(plugin.isArchive('zip'), true)
  })

  it('returns true for .ext in exts', () => {
    const plugin = makePlugin('attachment', { register: false })
    plugin.cfg = { archive: { exts: { zip: true } } }
    assert.equal(plugin.isArchive('.zip'), true)
  })
})

describe('content_type', () => {
  it('returns unknown/unknown for invalid ctype', () => {
    const plugin = makePlugin('attachment', { register: false })
    const connection = {
      transaction: { notes: { attachmentCtypes: [] } },
      logdebug: () => {},
    }
    plugin.re = { ct: /^([^/]+\/[^;\r\n ]+)/ }
    const result = plugin.contentType(connection, 'not a type')
    assert.equal(result, 'unknown/unknown')
  })
})

describe('unarchive_recursive', () => {
  beforeEach(_setUp)
  it('3layers', async () => {
    if (!plugin.bsdtarPath) return
    const files = await plugin.unarchiveRecursive(connection, `${directory}/3layer.zip`, '3layer.zip')
    assert.equal(files.length, 3)
  })

  it('empty.gz', async () => {
    if (!plugin.bsdtarPath) return
    const files = await plugin.unarchiveRecursive(connection, `${directory}/empty.gz`, 'empty.gz')
    assert.equal(files.length, 0)
  })

  it('encrypt.zip', async () => {
    if (!plugin.bsdtarPath) return
    const files = await plugin.unarchiveRecursive(connection, `${directory}/encrypt.zip`, 'encrypt.zip')
    // we see files list in encrypted zip, but we can't extract so no error here
    assert.equal(files?.length, 1)
  })

  it('encrypt-recursive.zip', async () => {
    if (!plugin.bsdtarPath) return
    try {
      await plugin.unarchiveRecursive(
        connection,
        `${directory}/encrypt-recursive.zip`,
        'encrypt-recursive.zip',
      )
      throw new Error('expected encrypted error')
    } catch (e) {
      // we can't extract encrypted file in encrypted zip so error here
      assert.equal(true, e.message.includes('encrypted'))
      const files = e.files || []
      assert.equal(files.length, 1)
    }
  })

  it('gz-in-zip.zip', async () => {
    if (!plugin.bsdtarPath) return
    const files = await plugin.unarchiveRecursive(connection, `${directory}/gz-in-zip.zip`, 'gz-in-zip.zip')
    // gz is not listable in bsdtar
    assert.equal(files.length, 1)
  })

  it('invalid.zip', async () => {
    if (!plugin.bsdtarPath) return
    const files = await plugin.unarchiveRecursive(connection, `${directory}/invalid.zip`, 'invalid.zip')
    // invalid zip is assumed to be just file, so error of bsdtar is ignored
    assert.equal(files.length, 0)
  })

  it('invalid-in-valid.zip', async () => {
    if (!plugin.bsdtarPath) return
    const files = await plugin.unarchiveRecursive(
      connection,
      `${directory}/invalid-in-valid.zip`,
      'invalid-in-valid.zip',
    )
    assert.equal(files.length, 1)
  })

  it('password.zip', async () => {
    if (!plugin.bsdtarPath) return
    const files = await plugin.unarchiveRecursive(connection, `${directory}/password.zip`, 'password.zip')
    // we see files list in encrypted zip, but we can't extract so no error here
    assert.equal(files.length, 1)
  })

  it('valid.zip', async () => {
    if (!plugin.bsdtarPath) return
    const files = await plugin.unarchiveRecursive(connection, `${directory}/valid.zip`, 'valid.zip')
    assert.equal(files.length, 1)
  })

  it('timeout', async () => {
    if (!plugin.bsdtarPath) return
    plugin.cfg.timeout = 0
    try {
      await plugin.unarchiveRecursive(
        connection,
        `${directory}/encrypt-recursive.zip`,
        'encrypt-recursive.zip',
      )
      throw new Error('expected timeout error')
    } catch (e) {
      assert.ok(e.message.includes('timeout'))
      const files = e.files || []
      assert.equal(files.length, 0)
    }
  })
})

describe('start_attachment', () => {
  beforeEach(_setUp)

  it('finds an message attachment', async () => {
    // const pi = plugin
    const txn = connection.transaction

    await new Promise((resolve) => {
      plugin.hookData(function () {
        // console.log(pi)
        const msgPath = path.join(moduleDir, 'fixtures', 'haraka-icon-attach.eml')
        // console.log(`msgPath: ${msgPath}`)
        const specimen = fs.readFileSync(msgPath, 'utf8')

        for (const line of specimen.split(/\r?\n/g)) {
          txn.addData(`${line}\r\n`)
        }

        txn.endData()
        txn.ensureBody()

        // console.dir(txn.message_stream)
        assert.deepEqual(txn.messageStream.idx['Apple-Mail=_65C16661-5FA8-4757-B627-13E55C40C8D7'], {
          start: 5232,
          end: 6384,
        })
        resolve()
      }, connection)
    })
  })
})

describe('wait_for_attachment_hooks and start_attachment (md5 only)', () => {
  // beforeEach(_set_up)

  it('wait_for_attachment_hooks sets attachment_next when count > 0', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    const plugin = makePlugin('attachment', { register: false })
    const connection = makeConnection({ withTxn: true })
    connection.transaction.notes.attachmentCount = 1

    plugin.waitForAttachmentHooks(function () {
      // should not be called immediately
      done(new Error('next should not be called'))
    }, connection)

    // ensure attachment_next was set
    setImmediate(() => {
      if (connection.transaction.notes.attachmentNext) return done()
      done(new Error('attachment_next not set'))
    })

}))

  it('start_attachment computes md5 and records attachment when no filename', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    const plugin = makePlugin('attachment', { register: false })
    const connection = makeConnection({ withTxn: true })
    const txn = connection.transaction
    txn.notes.attachments = []
    txn.notes.attachmentCtypes = []

    const stream = new PassThrough()

    // call start_attachment with no filename -> should only compute md5
    plugin.startAttachment(connection, 'application/octet-stream', null, null, stream)

    // write some data and end
    stream.write('hello world')
    stream.end()

    // wait for async md5 handler to run
    setTimeout(() => {
      try {
        if (!txn.notes.attachments || txn.notes.attachments.length === 0) {
          return done(new Error('no attachment recorded'))
        }
        const a = txn.notes.attachments[0]
        if (!a.md5) return done(new Error('md5 missing'))
        done()
      } catch (e) {
        done(e)
      }
    }, 20)

}))
})

describe('check_attachments', () => {

  const mkPlugin = (re = {}) => {
    const p = makePlugin('attachment', { register: false })
    p.cfg = { main: {} }
    p.re = {
      ct: /^([^/]+\/[^;\r\n ]+)/,
      ctype: [],
      file: [],
      archive: [],
      ...re,
    }
    return p
  }

  const mkConn = (notes = {}) =>
    makeConnection({
      txNotes: { attachmentCtypes: [], attachmentFiles: [], attachmentArchiveFiles: [], ...notes },
    })

  const run = (p, c) => new Promise((res) => p.checkAttachments((...a) => res(a), c))

  it('no transaction -> next()', async () => {
    assert.deepEqual(await run(mkPlugin(), {}), [])
  })

  it('relays a stored attachment_result', async () => {
    const c = mkConn({ attachmentResult: [constants.DENYSOFT, 'boom'] })
    assert.deepEqual(await run(mkPlugin(), c), [constants.DENYSOFT, 'boom'])
  })

  it('DENYs a disallowed file extension', async () => {
    const p = mkPlugin({ badExtn: /\.(exe)$/i })
    const c = mkConn({ attachmentFiles: ['resume.exe'] })
    const [code, msg] = await run(p, c)
    assert.equal(code, constants.DENY)
    assert.match(msg, /disallowed file extension \(exe\)/)
  })

  it('DENYs an unacceptable content type', async () => {
    const p = mkPlugin({ ctype: [/application\/x-bad/] })
    const c = mkConn({ attachmentCtypes: ['application/x-bad'] })
    const [code, msg] = await run(p, c)
    assert.equal(code, constants.DENY)
    assert.match(msg, /unacceptable content type/)
  })

  it('DENYs an unacceptable filename', async () => {
    const p = mkPlugin({ file: [/\.scr$/] })
    const c = mkConn({ attachmentFiles: ['photo.scr'] })
    const [code, msg] = await run(p, c)
    assert.equal(code, constants.DENY)
    assert.match(msg, /unacceptable attachment \(photo\.scr\)/)
  })

  it('DENYs an unacceptable archived filename', async () => {
    const p = mkPlugin({ archive: [/payload\.js$/] })
    const c = mkConn({ attachmentArchiveFiles: ['a/payload.js'] })
    const [code] = await run(p, c)
    assert.equal(code, constants.DENY)
  })

  it('extracts content types from the body and MIME children', async () => {
    const p = mkPlugin({ ctype: [/application\/zip/] })
    const c = mkConn()
    c.transaction.body = {
      header: { get: () => 'application/zip; charset=x' },
      children: [{ header: { get: () => 'image/png' } }],
    }
    const [code] = await run(p, c)
    assert.equal(code, constants.DENY) // matched the body content-type
  })

  it('walks nested multiparts (audit C1) — finds ctype 3 levels deep', async () => {
    const p = mkPlugin({ ctype: [/application\/x-bad/] })
    const c = mkConn()
    // multipart/mixed > multipart/alternative > multipart/related > [bad]
    c.transaction.body = {
      header: { get: () => 'multipart/mixed' },
      children: [
        {
          header: { get: () => 'multipart/alternative' },
          children: [
            {
              header: { get: () => 'multipart/related' },
              children: [{ header: { get: () => 'application/x-bad' } }],
            },
          ],
        },
      ],
    }
    const [code, msg] = await run(p, c)
    assert.equal(code, constants.DENY)
    assert.match(msg, /unacceptable content type \(application\/x-bad\)/)
  })

  it('passes a clean message', async () => {
    const c = mkConn({
      attachmentCtypes: ['text/plain'],
      attachmentFiles: ['notes.txt'],
    })
    assert.deepEqual(await run(mkPlugin(), c), [])
  })
})

describe('hook_data / content_type / start_attachment', () => {
  it('hook_data with no transaction calls next()', async () => {
    const p = makePlugin('attachment', { register: false })
    const args = await new Promise((res) => p.hookData((...a) => res(a), {}))
    assert.deepEqual(args, [])
  })

  it('hook_data initializes txn notes and registers the hook', async () => {
    const p = makePlugin('attachment', { register: false })
    const c = makeConnection({ withTxn: true })
    let hooked = false
    c.transaction.attachmentHooks = () => (hooked = true)
    await new Promise((res) => p.hookData((...a) => res(a), c))
    assert.equal(c.transaction.parseBody, 1)
    assert.deepEqual(c.transaction.notes.attachmentCtypes, [])
    assert.ok(hooked)
  })

  it('content_type records a recognized type', () => {
    const p = makePlugin('attachment', { register: false })
    p.re = { ct: /^([^/]+\/[^;\r\n ]+)/ }
    const c = {
      transaction: { notes: { attachmentCtypes: [] } },
      logdebug: () => {},
    }
    assert.equal(p.contentType(c, 'application/zip; charset=utf-8'), 'application/zip')
    assert.deepEqual(c.transaction.notes.attachmentCtypes, ['application/zip'])
  })

  it('start_attachment records a non-archive filename', () => {
    const p = makePlugin('attachment', { register: false })
    p.cfg = { main: {} }
    p.computeAndLogMd5sum = () => {}
    const c = makeConnection({ withTxn: true })
    c.transaction.notes.attachmentFiles = []
    c.logdebug = () => {}
    p.startAttachment(c, 'text/plain', 'readme.txt', null, {})
    assert.deepEqual(c.transaction.notes.attachmentFiles, ['readme.txt'])
  })
})

describe('start_attachment archive extraction', () => {
  beforeEach(_setUp)

  it('extracts a real zip via the attachment pipeline', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    if (!plugin.bsdtarPath) return done() // bsdtar not installed
    const txn = connection.transaction
    txn.notes.attachmentCount = 0
    txn.notes.attachmentFiles = []
    txn.notes.attachmentArchiveFiles = []
    connection.pause = () => {}
    connection.resume = () => {}
    plugin.computeAndLogMd5sum = () => {}
    txn.notes.attachmentNext = () => {
      try {
        assert.ok(txn.notes.attachmentArchiveFiles.length >= 1, 'archive contents were listed')
        done()
      } catch (e) {
        done(e)
      }
    }
    const stream = fs.createReadStream(`${directory}/valid.zip`)
    plugin.startAttachment(connection, 'application/zip', 'valid.zip', null, stream)

}))

  it('DENYs when archive nesting exceeds max_depth', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    if (!plugin.bsdtarPath) return done()
    const txn = connection.transaction
    txn.notes.attachmentCount = 0
    txn.notes.attachmentFiles = []
    txn.notes.attachmentArchiveFiles = []
    plugin.cfg.archive.maxDepth = 1 // 3layer.zip nests deeper
    connection.pause = () => {}
    connection.resume = () => {}
    plugin.computeAndLogMd5sum = () => {}
    txn.notes.attachmentNext = () => {
      try {
        assert.ok(Array.isArray(txn.notes.attachmentResult))
        assert.equal(txn.notes.attachmentResult[0], constants.DENY)
        done()
      } catch (e) {
        done(e)
      }
    }
    const stream = fs.createReadStream(`${directory}/3layer.zip`)
    plugin.startAttachment(connection, 'application/zip', '3layer.zip', null, stream)

}))
})

describe('config & init branches', () => {
  it('hook_init_master disables archives when bsdtar is absent', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    const p = makePlugin('attachment', { register: false })
    p.findBsdtarPath = async () => {
      throw new Error('nope')
    }
    p.hookInitMaster(() => {
      assert.equal(p.bsdtarPath, undefined)
      done()
    })

}))

  it('load_attachment_ini honors legacy archive_extensions config', () => {
    const p = makePlugin('attachment', { register: false })
    p.config.get = () => ({
      main: { archiveExtensions: 'zip rar', archiveMaxDepth: 9 },
      archive: {},
    })
    p.loadAttachmentIni()
    assert.equal(p.cfg.archive.exts.zip, true)
    assert.equal(p.cfg.archive.exts.rar, true)
    assert.equal(p.cfg.archive.maxDepth, 9)
  })
})
