#!/usr/bin/env node
import { builtinPlugins } from './registry'
import * as child from 'node:child_process'
import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import configModule, { createConfig } from '@tarakamail/config'
import constants from '@tarakamail/core/constants'
import { Address } from '@tarakamail/core/address'
import Notes from '@tarakamail/core/notes'
import utils from '@tarakamail/core/utils'
import nopt from 'nopt'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
async function main() {
// this script takes inspiration from:
// https://github.com/tnantoka/LooseLeaf/blob/master/bin/looseleaf
const base = path.join(__dirname, '..')
const ver = utils.getVersion(base)
const knownOpts = {
  version: Boolean,
  verbose: Boolean,
  help: [String, null],
  configs: path,
  install: path,
  list: Boolean,
  plugin: Array,
  force: Boolean,
  qlist: Boolean,
  qstat: Boolean,
  qempty: Boolean,
  qunstick: [String, null],
  graceful: Boolean,
  order: Boolean,
  test: [String, Array],
  ip: String,
  helo: String,
  ehlo: String,
  envfrom: String,
  envrcpt: [String, Array],
  message: path,
  'dump-mime': Boolean,
  'dump-stream': Boolean,
  'skip-deny': Boolean,
  'set-relay': Boolean,
}
const shortHands = {
  v: ['--version'],
  h: ['--help'],
  c: ['--configs'],
  i: ['--install'],
  l: ['--list'],
  p: ['--plugin'],
  f: ['--force'],
  o: ['--order'],
  t: ['--test'],
}
const parsed = nopt(knownOpts, shortHands, process.argv, 2)

const usage = `\x1B[32;40mTarakaMail\x1B[0m — A Node.js Email Server project
Usage: tarakamail [options] [path]
Options:
    -v, --version \t\tOutputs version number
    -h, --help    \t\tOutputs this help message
    -h NAME       \t\tShows help for NAME
    -c, --configs \t\tPath to your config directory
    -i, --install \t\tCopies the default configs to a specified dir
    -l, --list    \t\tList the plugins bundled with TarakaMail
    -p, --plugin  \t\tGenerate a new plugin with the given name
    -f, --force   \t\tForce overwriting of old files
    --qlist       \t\tList the outbound queue
    --qstat       \t\tGet statistics on the outbound queue
    --qunstick    \t\tUnstick (force delivery) for a given domain
    -o, --order   \t\tShow all registered plugins and their run order
    -t PLUGIN     \t\tPlugin test mode
    --------------- PLUGIN TEST MODE OPTIONS (all optional) --------------
    --ip IP       \t\tIP address to use
    --helo HELO   \t\tHELO to use
    --ehlo EHLO   \t\tEHLO to use
    --envfrom FROM\t\tMAIL FROM to use
    --envfrom TO  \t\tRCPT TO(s) to use
    --message FILE\t\tMessage file to use
    --dump-mime   \t\tDump the MIME structure and body text
    --dump-stream \t\tDump the MessageStream to stdout
    --skip-deny   \t\tContinue running hooks after DENY/DENYSOFT
    --set-relay   \t\tSet connection.relaying
`

function listPlugins(b, dir = 'plugins/') {
  if (!b) {
    return `\nBuilt-in plugins\n\t${Object.keys(builtinPlugins).join('\n\t')}\n`
  }

  const initalDir = path.join(b ?? base, dir)
  if (!fs.existsSync(initalDir)) return '\nNo local plugins found\n'
  const pluginDirs = [initalDir]

  for (const d of fs.readdirSync(initalDir)) {
    if (fs.statSync(path.join(initalDir, d)).isDirectory()) {
      pluginDirs.push(path.join(initalDir, d))
    }
  }

  let pluginList = ``
  for (const pd of pluginDirs) {
    pluginList += `\n${pd.match(/plugins.*$/)[0]}\n`

    for (const d of fs.readdirSync(pd)) {
      if (fs.statSync(path.join(pd, d)).isFile() && ~d.search('.js')) {
        pluginList += `\t${d.replace('.js', '')}\n`
      }
    }
  }

  pluginList += `\nNPM packages (${b ?? base})\n`
  const npmPlugins = []
  const modulesDir = path.join(b ?? base, 'node_modules')
  if (fs.existsSync(modulesDir)) {
    for (const entry of fs.readdirSync(modulesDir)) {
      if (!/^haraka-plugin-/.test(entry)) continue
      npmPlugins.push(entry.split('-').slice(2).join('-'))
    }
  }
  pluginList += `\t${npmPlugins.join('\n\t')}\n`

  return pluginList
}

// Warning messsage
function warning(msg) {
  console.error(`\x1b[31mwarning\x1b[0m: ${msg}`)
}

function fail(msg) {
  console.error(`\x1b[31merror\x1b[0m: ${msg}`)
  process.exit(-1)
}

function setupHostname(confPath) {
  utils.mkDir(confPath)

  const hostname = `${os.hostname()}${os.EOL}`

  ;['me', 'host_list'].forEach((f) => {
    const cfPath = path.join(confPath, f)

    try {
      if (fs.statSync(cfPath).isFile()) return
    } catch (ignore) {}

    try {
      fs.writeFileSync(cfPath, hostname)
    } catch (err) {
      warning(`Unable to write to config/${f}: ${err.message}`)
    }
  })
}

function setupBaseConfig(confPath) {
  utils.copyFile(path.join(base, 'config', 'connection.ini'), path.join(confPath, 'connection.ini'))
  utils.copyFile(path.join(base, 'config', 'smtp.ini'), path.join(confPath, 'smtp.ini'))
  utils.copyFile(path.join(base, 'config', 'log.ini'), path.join(confPath, 'log.ini'))
  utils.copyFile(path.join(base, 'config', 'plugins'), path.join(confPath, 'plugins'))
}

function configurePlugins(pluginManager) {
  pluginManager.installRoot = parsed.configs
  pluginManager.overridesDir = parsed.configs
  pluginManager.pluginSearchRoots = [
    path.join(parsed.configs, 'plugins'),
    path.join(parsed.configs, 'node_modules'),
  ]
  pluginManager.config = config
  pluginManager.environment = { ...process.env }
}

function noop() {}

async function importDefault(specifier) {
  const loaded = await import(specifier)
  return loaded.default ?? loaded
}

async function createCliOutbound() {
  const { createOutboundRuntime } = await import('@tarakamail/outbound')
  return createOutboundRuntime({
    queueDir: path.join(parsed.configs, 'queue'),
    platform: process,
  })
}

function tryCreateFile(filePath, data, info = {}, force = false) {
  try {
    utils.createFile(...arguments)
  } catch (e) {
    warning(`EEXIST, File exists '${filePath}'`)
  }
}

const readme = `TarakaMail

Congratulations on creating a new installation of TarakaMail.

This directory contains two key directories for how TarakaMail will function:

- config

        This directory contains configuration files for TarakaMail. The
        directory contains the default configuration. You probably want
        to modify some files in here, particularly 'smtp.ini'.

- plugins

        This directory contains custom plugins which you write to run in
        TarakaMail. The plugins which ship with TarakaMail are still available
        to use.

- docs/plugins

        This directory contains documentation for your plugins.

Documentation for TarakaMail is available via 'tarakamail -h <name>' where the name
is either the name of a plugin (without the .js extension) or the name of
a core TarakaMail module, such as 'Connection' or 'Transaction'.

To get documentation on writing a plugin type 'tarakamail -h Plugins'.
`

const packageJson = JSON.stringify(
  {
    name: 'tarakamail_local',
    description: 'An SMTP Server',
    version: '0.0.1',
    dependencies: {},
    repository: '',
    license: 'MIT',
  },
  null,
  2,
)

const pluginSrc = [
  '// %plugin%',
  '',
  '// documentation via: tarakamail -c %config% -h plugins/%plugin%',
  '',
  '// Put your plugin code here',
  '// type: `tarakamail -h Plugins` for documentation on how to create a plugin',
  '',
].join('\n')

const pluginDoc = [
  '%plugin%',
  '========',
  '',
  'Describe what your plugin does here.',
  '',
  'Configuration',
  '-------------',
  '',
  '* `config/some_file` - describe what effect this config file has',
  '',
].join('\n')

function getHooks() {
  // see haraka/Haraka#3306
  const piPath = path.resolve(parsed.configs, 'docs', 'Plugins.md')
  return fs
    .readFileSync(piPath)
    .toString()
    .split('## Available Hooks')[1] // discard everything before this string
    .split('### rcpt')[0] // discard everything after this string
    .match(/^-\s+\w+/gmu) // grab hook names from lines starting with '- '
    .map((a) => a.replace(/^-\s+/u, '')) // strip list prefix
}

const config = parsed.configs
  ? createConfig({ configDir: path.join(parsed.configs, 'config') })
  : configModule
let logger
let outbound
let plugins
if (parsed.version) {
  console.log(`\x1B[32;40mTarakaMail\x1B[0m — Version: ${ver}`)
} else if (parsed.list) {
  console.log(`\x1B[32;40m*global\x1B[0m\n${listPlugins()}`)
  if (parsed.configs) {
    console.log(`\x1B[32;40m*local\x1B[0m\n${listPlugins(parsed.configs)}`)
  }
} else if (parsed.help) {
  if (parsed.help === 'true') {
    console.log(usage)
    return
  }

  let mdPath
  const mdPaths = [
    path.join(base, 'docs', `${parsed.help}.md`),
    path.join(base, 'docs', 'plugins', `${parsed.help}.md`),
    path.join(base, 'docs', 'deprecated', `${parsed.help}.md`),
    path.join(base, 'node_modules', `haraka-plugin-${parsed.help}`, 'README.md'),
  ]
  if (parsed.configs) {
    mdPaths.unshift(path.join(parsed.configs, 'docs', 'plugins', `${parsed.help}.md`))
    mdPaths.unshift(path.join(parsed.configs, 'docs', `${parsed.help}.md`))
  }
  for (let i = 0, j = mdPaths.length; i < j; i++) {
    const _mdPath = mdPaths[i]
    if (fs.existsSync(_mdPath)) {
      mdPath = [_mdPath]
      break
    }
  }
  if (!mdPath) {
    warning(`No documentation found for: ${parsed.help}`)
    process.exit()
  }
  let pager = 'less'
  if (process.env.PAGER) {
    const pagerSplit = process.env.PAGER.split(/ +/)
    pager = pagerSplit.shift()
    mdPath = [...pagerSplit, ...mdPath]
  }

  const less = child.spawn(pager, mdPath, { stdio: 'inherit' })
  less.on('exit', function () {
    process.exit(0)
  })
} else if (parsed.configs && parsed.plugin) {
  const jsPath = path.join(parsed.configs, 'plugins', `${parsed.plugin}.js`)
  utils.createFile(jsPath, pluginSrc, { plugin: parsed.plugin, config: parsed.configs }, parsed.force)

  const docPath = path.join(parsed.configs, 'docs', 'plugins', `${parsed.plugin}.md`)
  utils.createFile(docPath, pluginDoc, { plugin: parsed.plugin, config: parsed.configs }, parsed.force)

  console.log(`Plugin ${parsed.plugin} created`)
  console.log(`Now edit javascript in:    ${jsPath}`)
  console.log(`Add the plugin to config:  ${path.join(parsed.configs, 'config', 'plugins')}`)
  console.log(`And edit documentation in: ${docPath}`)
} else if (parsed.qlist) {
  if (!parsed.configs) fail('qlist option requires config path')
  logger = await importDefault('@tarakamail/core/logger')
  if (!parsed.verbose) logger.log = noop // disable logging
  outbound = await createCliOutbound()
  ;(async () => {
    const qlist = await outbound.listQueue()
    for (const todo of qlist) {
      console.log(`Q: ${todo.file} rcpt:${todo.rcptTo.length} from:${todo.mailFrom} domain:${todo.domain}`)
    }
    process.exit()
  })()
} else if (parsed.qstat) {
  if (!parsed.configs) fail('qstat option requires config path')

  logger = await importDefault('@tarakamail/core/logger')
  if (!parsed.verbose) logger.log = noop // disable logging
  outbound = await createCliOutbound()
  ;(async () => {
    const stats = await outbound.statQueue()
    console.log(stats)
    process.exit()
  })()
} else if (parsed.qunstick) {
  if (!parsed.configs) fail('qunstick option requires config path')
  const domain = parsed.qunstick.toLowerCase()
  logger = await importDefault('@tarakamail/core/logger')
  if (!parsed.verbose) logger.log = noop // disable logging
  const cb = function () {
    process.exit()
  }
  if (domain == 'true') {
    await sendInternalCommand('flushQueue', cb)
  } else {
    await sendInternalCommand(`flushQueue ${domain}`, cb)
  }
} else if (parsed.graceful) {
  if (!parsed.configs) fail('graceful option requires config path')

  logger = await importDefault('@tarakamail/core/logger')
  if (!parsed.verbose) logger.log = noop // disable logging
  if (!config.get('smtp.ini').main.nodes) {
    console.log('Graceful restart not possible without `nodes` value in smtp.ini')
    process.exit()
  } else {
    await sendInternalCommand('gracefulRestart', () => {
      process.exit()
    })
  }
} else if (parsed.qempty) {
  if (!parsed.configs) fail('qempty option requires config path')
  fail('qempty is unimplemented')
} else if (parsed.order) {
  if (!parsed.configs) fail('order option requires config path')
  logger = await importDefault('@tarakamail/core/logger')
  if (!parsed.verbose) logger.log = noop // disable logging
  plugins = await importDefault('@tarakamail/core/plugins')
  configurePlugins(plugins)
  await plugins.loadPlugins()
  console.log('')
  for (const hook of getHooks()) {
    if (!plugins.registeredHooks[hook]) continue
    console.log(`Hook: ${hook} `.padEnd(80, '-'))
    console.log(`${'Plugin'.padEnd(35)} ${'Method'.padEnd(35)} ${'Prio'.padEnd(4)} T/O`)
    console.log('-'.repeat(80))
    for (let p = 0; p < plugins.registeredHooks[hook].length; p++) {
      const item = plugins.registeredHooks[hook][p]
      console.log(
        `${item.plugin.padEnd(35)} ${item.method.padEnd(35)} ${String(item.priority).padStart(4)} ${String(item.timeout).padStart(3)}`,
      )
    }
    console.log('')
  }
  process.exit()
} else if (parsed.test) {
  if (!parsed.configs) fail('test option requires config path')

  logger = await importDefault('@tarakamail/core/logger')
  logger.loglevel = logger.levels.PROTOCOL

  // Attempt to load message early
  let msg
  if (parsed.message) {
    try {
      msg = fs.readFileSync(parsed.message)
    } catch (e) {
      logger.crit(e.message)
      logger.dumpLogs(1)
    }
  }

  plugins = await importDefault('@tarakamail/core/plugins')
  configurePlugins(plugins)
  plugins.server = { notes: {} }
  await plugins.loadPlugins(parsed.test && parsed.test[0] !== 'all' ? parsed.test : null)
  const Connection = await importDefault('@tarakamail/core/connection')
  const client = {
    remote: {
      address: parsed.ip ? parsed.ip : '1.2.3.4',
      port: 1234,
    },
    destroy() {},
    on(event) {},
    end() {
      process.exit()
    },
    write(buf) {},
    resume() {},
    pause() {},
  }
  const server = {
    address() {
      return { port: 25, family: 'ipv4', address: '127.0.0.1' }
    },
    cfg: config.get('smtp.ini'),
    notes: new Notes(),
  }
  const connection = Connection.createConnection(client, server, server.cfg)
  if (parsed['set-relay']) connection.relaying = true

  const runNextHook = function () {
    const args = Array.prototype.slice.call(arguments)
    const code = args.shift()
    if (!parsed['skip-deny'] && code !== constants.ok && code !== constants.cont) {
      plugins.runHooks('quit', connection)
    } else {
      plugins.runHooks.apply(this, args)
    }
  }

  connection.connectRespond = function () {
    let helo = 'test.example.com'
    let mode = 'ehlo'
    if (parsed.ehlo) {
      helo = parsed.ehlo
    } else if (parsed.helo) {
      helo = parsed.helo
      mode = 'helo'
    }
    connection.hello.host = helo
    runNextHook(arguments[0], mode, connection, helo)
  }
  connection.heloRespond = connection.ehloRespond = function () {
    const args = arguments
    const mail = new Address(parsed.envfrom ? parsed.envfrom : 'test@example.com')
    connection.initTransaction(function () {
      connection.transaction.mailFrom = mail
      runNextHook(args[0], 'mail', connection, [mail, null])
    })
  }
  connection.mailRespond = function () {
    const rcpt = new Address(parsed.envrcpt ? parsed.envrcpt : 'test@example.com')
    this.transaction.rcptTo.push(rcpt)
    runNextHook(arguments[0], 'rcpt', connection, [rcpt, null])
  }
  connection.rcptRespond = function () {
    connection.transaction.parseBody = true
    runNextHook(arguments[0], 'data', connection)
  }
  connection.dataRespond = function () {
    const args = arguments
    // Add data to stream
    if (msg) {
      let buf = msg
      let offset
      while ((offset = utils.indexOfLF(buf)) !== -1) {
        const line = buf.slice(0, offset + 1)
        if (buf.length > offset) {
          buf = buf.slice(offset + 1)
        }
        connection.transaction.addData(line)
        connection.transaction.dataBytes += line.length
      }
    } else {
      // Add empty data to initialize message_stream
      connection.transaction.addData('')
    }
    connection.dataDone(function () {
      runNextHook(args[0], 'data_post', connection)
    })
  }
  connection.dataPostRespond = function () {
    const args = arguments
    // Dump MIME structure and decoded body text?
    function dumpMimeStructure(body) {
      console.log(`Found MIME part ${body.ct}`)
      console.log(body.bodytext)
      for (let m = 0, l = body.children.length; m < l; m++) {
        dumpMimeStructure(body.children[m])
      }
    }
    if (parsed['dump-mime']) {
      dumpMimeStructure(connection.transaction.body)
    }
    if (parsed['dump-stream']) {
      console.log('STREAM:')
      connection.transaction.messageStream.on('end', function () {
        runNextHook(args[0], 'queue', connection)
      })
      connection.transaction.messageStream.pipe(process.stdout)
    } else {
      runNextHook(args[0], 'queue', connection)
    }
  }
  connection.queueRespond = function () {
    runNextHook(arguments[0], 'queue_ok', connection)
  }
  connection.queueOkRespond = function () {
    runNextHook(arguments[0], 'quit', connection)
  }
} else if (parsed.configs) {
  // Cluster workers re-execute process.argv[1]. Point them at the actual ESM
  // entry in both live-source and built-package execution modes.
  const entryPath = path.join(__dirname, __filename.endsWith('.ts') ? 'index.ts' : 'index.js')

  const baseDir = process.argv[3]
  const errMsg = `Did you install a TarakaMail config? (tarakamail -i ${baseDir})`
  if (!fs.existsSync(baseDir)) {
    fail(`No such directory: ${baseDir}\n${errMsg}`)
  }

  const smtpIniPath = path.join(baseDir, 'config', 'smtp.ini')
  const smtpJson = path.join(baseDir, 'config', 'smtp.json')
  const smtpYaml = path.join(baseDir, 'config', 'smtp.yaml')
  if (!fs.existsSync(smtpIniPath) && !fs.existsSync(smtpJson) && !fs.existsSync(smtpYaml)) {
    fail(`No smtp.ini at: ${smtpIniPath}\n${errMsg}`)
  }

  process.argv[1] = entryPath
  process.env.HARAKA = parsed.configs
  await import('./index')
} else if (parsed.install) {
  const pa = parsed.install
  utils.mkDir(parsed.install)
  for (const d of ['plugins', 'docs', 'config']) {
    utils.mkDir(path.join(pa, d))
  }
  const pluginDocs = path.join(base, 'docs', 'Plugins.md')
  if (fs.existsSync(pluginDocs)) utils.copyFile(pluginDocs, path.join(pa, 'docs', 'Plugins.md'))
  tryCreateFile(path.join(pa, 'README'), readme, {}, parsed.force)
  tryCreateFile(path.join(pa, 'package.json'), packageJson, {}, parsed.force)
  const bytes = randomBytes(32)
  tryCreateFile(path.join(pa, 'config', 'internalcmd_key'), bytes.toString('hex'), {}, parsed.force)
  setupHostname(path.join(pa, 'config'))
  setupBaseConfig(path.join(pa, 'config'))
} else {
  console.log('\x1b[31;40mError\x1b[0m: Undefined or erroneous arguments\n')
  console.log(usage)
}

async function sendInternalCommand(cmd, done) {
  const key = config.get('internalcmd_key')
  const smtpIni = config.get('smtp.ini')
  const coreServer = await importDefault('@tarakamail/core/server')
  const listenAddrs = coreServer.getListenAddrs(smtpIni.main)
  const hp = /^\[?([^\]]+)\]?:(\d+)$/.exec(listenAddrs[0])
  if (!hp) throw 'No listen address in smtp.ini'
  // console.log("Connecting to " + listen_addrs[0]);
  const sock = net.connect(hp[2], hp[1], function () {
    sock.once('data', function (data) {
      // this is the greeting. Ignore it...
      sock.write(`INTERNALCMD ${key ? `key:${key} ` : ''}${cmd}\r\n`)
      sock.once('data', function (data2) {
        console.log(data2.toString().replace(/\r?\n$/, ''))
        sock.write('QUIT\r\n')
        sock.once('data', function (data3) {
          sock.end()
        })
      })
    })
  })
  sock.on('end', done)
}

}

await main()
