import * as fs from "node:fs"
import * as path from "node:path"
import * as vm from "node:vm"
import { fileURLToPath } from 'node:url'
import constants from "@tarakamail/core/constants"
import config, { createConfig } from "@tarakamail/config"
import logger from "./logger"
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const moduleDir = fileURLToPath(new URL('.', import.meta.url))
// node built-ins
// npm modules
// local modules
let defaultManager

class Plugin {
  constructor(name, options = {}) {
    this.manager = options.manager ?? defaultManager
    // strip the haraka-plugin- prefix for identity, as core Haraka does, so
    // results land under the short name; path resolution keeps the full name
    this.name = name.startsWith('haraka-plugin-') ? name.slice(14) : name
    this.base = {}
    this.timeout = 10
    this.pluginPath = this._getPluginPath(name)
    this.config = this._getConfig()
    this.hooks = {}
    this.lastErr = ''

    // Set in server.js; initialized to empty object
    // to prevent it from blowing up any unit tests.
    this.server = this.manager.server
    this.environment = this.manager.environment

    logger.addLogMethods(this, this.name)

    this._compile()
  }

  register() {
    // Plugin lifecycle hook - can be overridden via inherits()
  }

  harakaRequire(name) {
    return require(`./${name}`)
  }

  coreRequire(name) {
    return this.harakaRequire(name)
  }

  _hasPackageJson(candidatePath) {
    if (/\/package\.json$/.test(candidatePath)) {
      this.hasPackageJson = true
      return
    }

    const enclosingDir = path.dirname(candidatePath)
    if (fileExists(path.join(enclosingDir, 'package.json'))) {
      this.hasPackageJson = true
      return true
    }
    return false
  }

  _getPluginPath(name) {
    let fixtureDir = moduleDir
    this.hasPackageJson = false
    if (!name) name = this.name
    if (this.manager.modules.has(this.name)) {
      this.isEsm = true
      return `builtin:${this.name}`
    }
    const paths = []
    if (
      path.basename(fixtureDir) === 'lib' &&
      path.basename(path.dirname(fixtureDir)) === '@tarakamail/test-fixtures' &&
      path.basename(path.dirname(path.dirname(fixtureDir))) === 'node_modules'
    ) {
      // __dirname ends with node_modules/@tarakamail/test-fixtures/lib

      /*eslint no-global-assign: ["error", {"exceptions": ["__dirname"]}] */
      /*eslint no-native-reassign: ["error", {"exceptions": ["__dirname"]}] */
      fixtureDir = path.resolve(fixtureDir, '..', '..', '..')
    }

    if ('lib' === path.basename(fixtureDir)) {
      // for haraka-test-fixture tests
      const packageRoot = ['src', 'dist'].includes(path.basename(path.dirname(fixtureDir)))
        ? path.resolve(fixtureDir, '..', '..')
        : path.resolve(fixtureDir, '..')
      paths.push(
        path.resolve(packageRoot, `${name}.js`),
        path.resolve(packageRoot, name, 'package.json'),
        path.resolve(packageRoot, 'test', 'fixtures', `${name}.js`),
        path.resolve(packageRoot, 'test', 'fixtures', name, 'package.json'),
      )
    } else if ('plugins' == path.basename(fixtureDir)) {
      // for 'inherits' in Haraka/tests/plugins/*.js
      paths.push(path.resolve(fixtureDir, `${name}.js`), path.resolve(fixtureDir, name, 'package.json'))
    } else {
      if (dirExists(path.join(fixtureDir, 'plugins'))) {
        // Haraka/plugins/*.js && Haraka/node_modules/*
        paths.push(
          path.resolve(fixtureDir, 'plugins', `${name}.js`),
          path.resolve(fixtureDir, 'plugins', name, 'package.json'),
          path.resolve(fixtureDir, 'node_modules', name, 'package.json'),
        )
      } else {
        // npm packaged plugins
        paths.push(
          // npm packaged plugin inheriting an npm packaged plugin
          path.resolve(fixtureDir, 'node_modules', name, 'package.json'),

          path.resolve(fixtureDir, `${name}.js`),
          path.resolve(fixtureDir, 'package.json'),
        )
      }
    }
    // console.log(paths);

    for (let i = 0; i < paths.length; i++) {
      try {
        fs.statSync(paths[i])
        this._hasPackageJson(paths[i])
        return paths[i]
      } catch (err) {
        switch (err.code) {
          case 'ENOENT':
            break
          default:
            console.error(`Error checking for plugin ${name} at ${paths[i]}: ${err.message}`)
        }
      }
    }
  }

  _getConfig() {
    if (this.isEsm) return this.manager.config.moduleConfig(this.manager.root)
    if (this.hasPackageJson) {
      // It's a package/folder plugin - look in plugin folder for defaults,
      // haraka/config folder for overrides
      return this.manager.config.moduleConfig(path.dirname(this.pluginPath), this.manager.installRoot)
    }

    return this.manager.config.moduleConfig(this.manager.root)
  }

  registerHook(hookName, methodName, priority) {
    priority = parseInt(priority)
    if (!priority) priority = 0
    if (priority > 100) priority = 100
    if (priority < -100) priority = -100

    if (!Array.isArray(this.manager.registeredHooks[hookName])) {
      this.manager.registeredHooks[hookName] = []
    }
    this.manager.registeredHooks[hookName].push({
      plugin: this.name,
      method: methodName,
      priority,
      timeout: this.timeout,
      order: this.manager.order++,
    })
    this.hooks[hookName] = this.hooks[hookName] || []
    this.hooks[hookName].push(methodName)

    this.loginfo(`registered hook ${hookName} to ${this.name}.${methodName} priority ${priority}`)
  }

  _getCode(piPath) {
    if (this.hasPackageJson) {
      let packageDir = path.dirname(piPath)
      if (/^win(32|64)/.test(process.platform)) {
        // escape the c:\path\back\slashes else they disappear
        packageDir = packageDir.replace(/\\/g, '\\\\')
      }
      // escape quotes to prevent string-literal breakouts from unusual paths
      packageDir = packageDir.replace(/"/g, '\\"')

      return `const _p = require("${packageDir}"); for (const k in _p) { exports[k] = _p[k] }`
    }

    try {
      return `"use strict";\n${fs.readFileSync(piPath)}`
    } catch (err) {
      throw `Loading plugin ${this.name} failed: ${err}`
    }
  }

  inherits(parentName) {
    const parentPlugin = this.manager._loadAndCompilePlugin(parentName)

    // A core base plugin (e.g. 'auth/authBase', 'queue/discard') is
    // not resolvable from a standalone plugin's test environment;
    // _get_plugin_path() then falls through to the current plugin's
    // own package.json, so `parent_plugin` is really *this* plugin.
    // Inheriting from ourselves and re-invoking register() recurses
    // until the stack overflows. Treat an unresolved core base plugin
    // as a no-op instead.
    if (parentPlugin.pluginPath === this.pluginPath) {
      this.logdebug(`inherits('${parentName}') not resolvable in test fixtures; skipping`)
      return
    }

    for (const method in parentPlugin) {
      if (!this[method]) {
        this[method] = parentPlugin[method]
      }
    }
    if (parentPlugin.register) {
      parentPlugin.register.call(this)
    }
        this.base[parentName.replace(/_+([a-zA-Z0-9])/g, (_match, character) => character.toUpperCase())] = parentPlugin
  }

  _makeCustomRequire() {
    return (module) => {
      if (this.hasPackageJson) {
        const mod = require(module)
        return mod
      }

      if (module === './config') {
        return this.config
      }

      if (!/^\./.test(module)) {
        return require(module)
      }

      for (const ext of [`${module}.js`, module]) {
        if (fs.existsSync(path.join(moduleDir, ext))) {
          return require(module)
        }
      }

      return require(path.join(path.dirname(this.pluginPath), module))
    }
  }

  _compile() {
    const pp = this.pluginPath
    if (!pp) throw 'could not find path to plugin'
    if (this.isEsm) {
      Object.assign(this, this.manager.modules.get(this.name).module)
      return
    }
    const code = this._getCode(pp)
    if (!code) return

    const sandbox = {
      require: this._makeCustomRequire(),
      __filename: pp,
      __dirname: path.dirname(pp),
      exports: this,
      console,
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
      process,
      Buffer,
      Math,
      server: this.manager.server,
      setImmediate,
    }
    if (this.hasPackageJson) {
      delete sandbox.__filename
    }
    constants.import(sandbox)
    runInSandbox(code, sandbox, this.pluginPath)
  }
}

function runInSandbox(code, sandbox, filename) {
  if (typeof vm.Script === 'function' && typeof vm.createContext === 'function') {
    const context = vm.createContext(sandbox)
    const script = new vm.Script(code, {
      filename,
      displayErrors: true,
    })
    return script.runInContext(context, { displayErrors: true })
  }

  // Backward-compat fallback for older runtimes.
  return vm.runInNewContext(code, sandbox, filename)
}

function dirExists(dir) {
  try {
    if (fs.statSync(dir).isDirectory()) return true
  } catch (ignore) {}
  return false
}

function fileExists(filePath) {
  try {
    if (fs.statSync(filePath).isFile()) return true
  } catch (ignore) {
    // console.error(ignore);
  }
  return false
}

const normalizeRoot = (root) => {
  if (root instanceof URL) return fileURLToPath(root)
  return path.resolve(root)
}

export class PluginManager {
  constructor(options = {}) {
    this.root = normalizeRoot(options.root ?? moduleDir)
    this.installRoot = options.installRoot ? normalizeRoot(options.installRoot) : undefined
    this.config = options.config ?? config
    this.server = options.server ?? { notes: {} }
    this.environment = options.environment ?? {}
    this.modules = new Map()
    this.registeredHooks = {}
    this.registeredPlugins = {}
    this.pluginList = []
    this.order = 0
    logger.addLogMethods(this, 'plugins')
  }

  setRoot(root) {
    this.root = normalizeRoot(root)
  }

  setPluginModule(name, pluginModule) {
    this.modules.set(name, { module: pluginModule.default ?? pluginModule })
  }

  createPlugin(name) {
    return new Plugin(name, { manager: this })
  }

  loadPlugin(name) {
    this.loginfo(`loading ${name}`)
    const plugin = this._loadAndCompilePlugin(name)
    if (plugin) this._registerPlugin(plugin)
    this.registeredPlugins[name] = plugin
  }

  _loadAndCompilePlugin(name) {
    const plugin = this.createPlugin(name)
    if (!plugin.pluginPath) {
      throw `Loading plugin ${plugin.name} failed: No plugin with this name found`
    }
    plugin._compile()
    return plugin
  }

  _registerPlugin(plugin) {
    for (const method in plugin) {
      const match = method.match(/^hook([A-Z].+)/)
      if (match && typeof plugin[method] === 'function') {
        plugin.registerHook(match[1].replace(/[A-Z]/g, (character) => `_${character.toLowerCase()}`), method)
      }
    }
    if (plugin.register) plugin.register.call(plugin)
  }

  loadPlugins(pluginNames) {
    for (const name of Array.isArray(pluginNames) ? pluginNames : [pluginNames]) {
      try {
        this.loadPlugin(name)
      } catch (err) {
        this.logerror(`Failed to load plugin ${name}: ${err}`)
      }
    }
  }

  shutdownPlugins() {
    for (const name in this.registeredPlugins) {
      const plugin = this.registeredPlugins[name]
      if (!plugin || typeof plugin.shutdown !== 'function') continue
      try {
        plugin.shutdown()
      } catch (err) {
        this.logerror(`Error shutting down ${name}: ${err}`)
      }
    }
    this.registeredPlugins = {}
    this.registeredHooks = {}
    this.pluginList = []
    this.modules.clear()
    this.order = 0
  }

  close() {
    this.shutdownPlugins()
    this.config.close?.()
  }
}

export const createPluginManager = (options) => new PluginManager(options)

export const createPluginTestHarness = (options = {}) => {
  const root = normalizeRoot(options.root ?? moduleDir)
  const ownedConfig = options.config ?? createConfig({ configDir: path.join(root, 'config'), watch: false })
  const manager = createPluginManager({ ...options, root, config: ownedConfig })
  for (const [name, pluginModule] of Object.entries(options.modules ?? {})) {
    manager.setPluginModule(name, pluginModule)
  }
  return {
    config: ownedConfig,
    manager,
    server: manager.server,
    makePlugin(name, { register = true, configDir } = {}) {
      const plugin = manager.createPlugin(name)
      if (configDir) {
        const resolved = path.isAbsolute(configDir) ? configDir : path.resolve(root, configDir)
        plugin.config = manager.config.moduleConfig(resolved)
      }
      if (register) plugin.register()
      return plugin
    },
    close: () => manager.close(),
  }
}

defaultManager = createPluginManager({ root: moduleDir, config })

for (const property of ['registered_hooks', 'registered_plugins', 'plugin_list', 'server']) {
  Object.defineProperty(Plugin, property, {
    get: () => defaultManager[property],
    set: (value) => {
      defaultManager[property] = value
    },
  })
}
Plugin.Plugin = Plugin
Plugin.setPluginRoot = (root) => defaultManager.setRoot(root)
Plugin.setPluginModule = (name, pluginModule) => defaultManager.setPluginModule(name, pluginModule)
for (const method of ['load_plugin', '_load_and_compile_plugin', '_register_plugin', 'load_plugins', 'shutdown_plugins']) {
  Plugin[method] = (...args) => defaultManager[method](...args)
}
logger.addLogMethods(Plugin, 'plugins')

export default Plugin
export { config }
export const pluginList = defaultManager.pluginList
export const registeredHooks = defaultManager.registeredHooks
export const registeredPlugins = defaultManager.registeredPlugins
