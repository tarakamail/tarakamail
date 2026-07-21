import { createRequire as __createRequire } from 'node:module'
import { fileURLToPath as __fileURLToPath } from 'node:url'
import { dirname as __pathDirname } from 'node:path'
import * as __cjsImport0 from './logger'
import * as __cjsImport1 from '@tarakamail/config'
import * as __cjsImport2 from '@tarakamail/constants'

const __nativeRequire = __createRequire(import.meta.url)
const require = (specifier) => {
  switch (specifier) {
    case './logger': return __cjsImport0.default ?? __cjsImport0
    case '@tarakamail/config': return __cjsImport1.default ?? __cjsImport1
    case '@tarakamail/constants': return __cjsImport2.default ?? __cjsImport2
    default: {
      const loaded = __nativeRequire(specifier)
      return loaded?.default ?? loaded
    }
  }
}
require.resolve = __nativeRequire.resolve
require.cache = __nativeRequire.cache
require.main = __nativeRequire.main
require.extensions = __nativeRequire.extensions
const module = { exports: {} }
const exports = module.exports
const __filename = __fileURLToPath(import.meta.url)
const __dirname = __pathDirname(__filename)
// node built-ins
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

// npm modules
const constants = require('@tarakamail/constants')
const config = require('@tarakamail/config')

// local modules
const logger = require('./logger')

exports.registered_hooks = {}
exports.registered_plugins = {}
exports.plugin_list = []

let order = 0
const esmPluginModules = new Map()

class Plugin {
  constructor(name) {
    // strip the haraka-plugin- prefix for identity, as core Haraka does, so
    // results land under the short name; path resolution keeps the full name
    this.name = name.startsWith('haraka-plugin-') ? name.slice(14) : name
    this.base = {}
    this.timeout = 10
    this.plugin_path = this._get_plugin_path(name)
    this.config = this._get_config()
    this.hooks = {}
    this.last_err = ''

    // Set in server.js; initialized to empty object
    // to prevent it from blowing up any unit tests.
    this.server = { notes: {} }

    constants.import(global)

    logger.add_log_methods(this, this.name)

    this._compile()
  }

  register() {
    // Plugin lifecycle hook - can be overridden via inherits()
  }

  haraka_require(name) {
    return require(`./${name}`)
  }

  core_require(name) {
    return this.haraka_require(name)
  }

  _has_package_json(candidate_path) {
    if (/\/package\.json$/.test(candidate_path)) {
      this.hasPackageJson = true
      return
    }

    const enclosing_dir = path.dirname(candidate_path)
    if (fileExists(path.join(enclosing_dir, 'package.json'))) {
      this.hasPackageJson = true
      return true
    }
    return false
  }

  _get_plugin_path(name) {
    let fixtureDir = __dirname
    this.hasPackageJson = false
    if (!name) name = this.name
    if (esmPluginModules.has(this.name)) {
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
        this._has_package_json(paths[i])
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

  _get_config() {
    if (this.isEsm) return config.module_config(process.cwd())
    if (this.hasPackageJson) {
      // It's a package/folder plugin - look in plugin folder for defaults,
      // haraka/config folder for overrides
      return config.module_config(path.dirname(this.plugin_path), process.env.HARAKA || __dirname)
    }

    if (process.env.HARAKA) {
      // Plain .js file, installed mode - look in core folder for defaults,
      // install dir for overrides
      return exports.config.module_config(__dirname, process.env.HARAKA)
    }

    if (process.env.HARAKA_TEST_DIR) {
      return config.module_config(process.env.HARAKA_TEST_DIR)
    }

    // Plain .js file, git mode - just look in this folder
    return config.module_config(__dirname)
  }

  register_hook(hook_name, method_name, priority) {
    priority = parseInt(priority)
    if (!priority) priority = 0
    if (priority > 100) priority = 100
    if (priority < -100) priority = -100

    if (!Array.isArray(exports.registered_hooks[hook_name])) {
      exports.registered_hooks[hook_name] = []
    }
    exports.registered_hooks[hook_name].push({
      plugin: this.name,
      method: method_name,
      priority,
      timeout: this.timeout,
      order: order++,
    })
    this.hooks[hook_name] = this.hooks[hook_name] || []
    this.hooks[hook_name].push(method_name)

    this.loginfo(`registered hook ${hook_name} to ${this.name}.${method_name} priority ${priority}`)
  }

  _get_code(pi_path) {
    if (this.hasPackageJson) {
      let packageDir = path.dirname(pi_path)
      if (/^win(32|64)/.test(process.platform)) {
        // escape the c:\path\back\slashes else they disappear
        packageDir = packageDir.replace(/\\/g, '\\\\')
      }
      // escape quotes to prevent string-literal breakouts from unusual paths
      packageDir = packageDir.replace(/"/g, '\\"')

      return `const _p = require("${packageDir}"); for (const k in _p) { exports[k] = _p[k] }`
    }

    try {
      return `"use strict";\n${fs.readFileSync(pi_path)}`
    } catch (err) {
      throw `Loading plugin ${this.name} failed: ${err}`
    }
  }

  inherits(parent_name) {
    const parent_plugin = plugins._load_and_compile_plugin(parent_name)

    // A core base plugin (e.g. 'auth/auth_base', 'queue/discard') is
    // not resolvable from a standalone plugin's test environment;
    // _get_plugin_path() then falls through to the current plugin's
    // own package.json, so `parent_plugin` is really *this* plugin.
    // Inheriting from ourselves and re-invoking register() recurses
    // until the stack overflows. Treat an unresolved core base plugin
    // as a no-op instead.
    if (parent_plugin.plugin_path === this.plugin_path) {
      this.logdebug(`inherits('${parent_name}') not resolvable in test fixtures; skipping`)
      return
    }

    for (const method in parent_plugin) {
      if (!this[method]) {
        this[method] = parent_plugin[method]
      }
    }
    if (parent_plugin.register) {
      parent_plugin.register.call(this)
    }
    this.base[parent_name] = parent_plugin
  }

  _make_custom_require() {
    return (module) => {
      if (this.hasPackageJson) {
        const mod = require(module)
        constants.import(global)
        global.server = plugins.server
        return mod
      }

      if (module === './config') {
        return this.config
      }

      if (!/^\./.test(module)) {
        return require(module)
      }

      for (const ext of [`${module}.js`, module]) {
        if (fs.existsSync(path.join(__dirname, ext))) {
          return require(module)
        }
      }

      return require(path.join(path.dirname(this.plugin_path), module))
    }
  }

  _compile() {
    const pp = this.plugin_path
    if (!pp) throw 'could not find path to plugin'
    if (this.isEsm) {
      Object.assign(this, esmPluginModules.get(this.name))
      return
    }
    const code = this._get_code(pp)
    if (!code) return

    const sandbox = {
      require: this._make_custom_require(),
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
      server: plugins.server,
      setImmediate,
    }
    if (this.hasPackageJson) {
      delete sandbox.__filename
    }
    constants.import(sandbox)
    runInSandbox(code, sandbox, this.plugin_path)
  }
}

Plugin.setPluginModule = (name, pluginModule) => {
  esmPluginModules.set(name, pluginModule.default ?? pluginModule)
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

module.exports = Plugin

const plugins = exports

plugins.Plugin = Plugin

plugins.server = { notes: {} }

logger.add_log_methods(plugins, 'plugins')

plugins.load_plugin = (name) => {
  plugins.loginfo(`loading ${name}`)

  const plugin = plugins._load_and_compile_plugin(name)
  if (plugin) {
    plugins._register_plugin(plugin)
  }

  plugins.registered_plugins[name] = plugin
}

plugins._load_and_compile_plugin = (name) => {
  const plugin = new Plugin(name)
  if (!plugin.plugin_path) {
    throw `Loading plugin ${plugin.name} failed: No plugin with this name found`
  }
  plugin._compile()
  return plugin
}

plugins._register_plugin = (plugin) => {
  // Auto-detect and register hook_* methods
  for (const method in plugin) {
    const match = method.match(/^hook_(.+)/)
    if (!match) continue
    const hook_name = match[1]
    if (typeof plugin[method] === 'function') {
      plugin.register_hook(hook_name, method)
    }
  }

  // Call plugin's register() override point
  if (plugin.register) {
    plugin.register.call(plugin)
  }
}

plugins.load_plugins = (plugin_names) => {
  // Load multiple plugins at once
  if (!Array.isArray(plugin_names)) {
    plugin_names = [plugin_names]
  }

  for (const name of plugin_names) {
    try {
      plugins.load_plugin(name)
    } catch (err) {
      plugins.logerror(`Failed to load plugin ${name}: ${err}`)
    }
  }
}

plugins.shutdown_plugins = () => {
  for (const name in plugins.registered_plugins) {
    const plugin = plugins.registered_plugins[name]
    if (plugin && typeof plugin.shutdown === 'function') {
      try {
        plugin.shutdown()
      } catch (err) {
        plugins.logerror(`Error shutting down ${name}: ${err}`)
      }
    }
  }

  plugins.registered_plugins = {}
  plugins.registered_hooks = {}
  plugins.plugin_list = []
}


const __cjsDefault = module.exports
export default __cjsDefault
const __cjsNamed0 = __cjsDefault.config
export { __cjsNamed0 as config }
const __cjsNamed1 = __cjsDefault.plugin_list
export { __cjsNamed1 as plugin_list }
const __cjsNamed2 = __cjsDefault.registered_hooks
export { __cjsNamed2 as registered_hooks }
const __cjsNamed3 = __cjsDefault.registered_plugins
export { __cjsNamed3 as registered_plugins }
