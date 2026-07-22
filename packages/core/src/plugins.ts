const api = {}
import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
import fsModule from 'node:fs'
import pathModule from 'node:path'
import vmModule from 'node:vm'
import configModule from '@tarakamail/config'
import constantsModule from '@tarakamail/core/constants'
import loggerModule from './logger'
const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)




// load all defined plugins

// node built-ins
const fs = fsModule
const path = pathModule
const vm = vmModule
const packageRoot = path.resolve(__dirname, '..')
const camelCaseMethod = (name) => name.replace(/[-_]+([a-zA-Z0-9])/g, (_match, character) => character.toUpperCase())
const snakeCaseHook = (name) =>
    `${name[0].toLowerCase()}${name.slice(1)}`.replace(/[A-Z]/g, (character) => `_${character.toLowerCase()}`)

// npm modules
api.config = configModule.moduleConfig(packageRoot)
const constants = constantsModule

// local modules
const logger = loggerModule

api.registeredHooks = {}
api.registeredPlugins = {}
api.pluginList = []
api.installRoot = packageRoot
api.overridesDir = undefined
api.pluginSearchRoots = []
api.environment = {}
api._order = 0
api._builtinPluginLoaders = new Map()
api._builtinPluginModules = new Map()

class Plugin {
    constructor(name, manager = api) {
        this.manager = manager
        this.server = manager.server
        this.environment = manager.environment
        this.name = name
        this.base = {}
        this.timeout = getTimeout(name, manager)
        this._getPluginPath()
        this.config = this._getConfig()
        this.hooks = {}
    }

    harakaRequire(name) {
        return require(`./${name}`)
    }

    _getPluginPath() {
        /* From https://github.com/haraka/Haraka/pull/1278#issuecomment-168856528
        In Development mode, or install via a plain "git clone":

            Plain plugin in plugins/ folder
            Plugin in a folder in plugins/<name>/ folder. Contains a package.json.
            Plugin in node_modules. Contains a package.json file.

        In "installed" mode (via haraka -i <path>):

            Plain plugin in <path>/plugins/ folder
            Plugin in a folder in <path>/plugins/<name>/folder. (same concept as above)
            Plugin in <path>/node_modules. Contains a package.json file.
            Core plugin in <core_haraka_dir>/plugins/ folder
            Plugin in a folder in <core_haraka_dir>/plugins/<name>/ folder. (same concept as above)
            Plugin in <core_haraka_dir>/node_modules.
        */

        this.hasPackageJson = false
        const name = this.name.startsWith('haraka-plugin-') ? this.name.slice(14) : this.name
        if (this.name !== name) this.name = name

        if (this.manager._builtinPluginLoaders.has(name)) {
            this.isBuiltin = true
            this.pluginPath = `builtin:${name}`
            return
        }

        let paths = []
        for (const searchRoot of this.manager.pluginSearchRoots ?? []) {
            // Installed mode - started via bin/haraka
            paths = [...paths, ...pluginSearchPaths(searchRoot, name)]

            // permit local "folder" plugins (/$name/package.json) (see #1649)
            paths.push(
                path.resolve(searchRoot, 'plugins', name, 'package.json'),
                path.resolve(searchRoot, 'node_modules', name, 'package.json'),
            )
        }

        // development mode
        paths = [...paths, ...pluginSearchPaths(this.manager.installRoot, name)]
        for (const pp of paths) {
            if (this.pluginPath) continue
            try {
                fs.statSync(pp)
                this.pluginPath = pp
                if (path.basename(pp) === 'package.json') {
                    this.hasPackageJson = true
                }
            } catch (ignore) {}
        }
    }

    _getConfig() {
        if (this.isBuiltin) {
            return this.manager.config.moduleConfig(packageRoot, this.manager.overridesDir)
        }
        if (this.hasPackageJson) {
            // It's a package/folder plugin - look in plugin folder for defaults,
            // haraka/config folder for overrides
            return this.manager.config.moduleConfig(path.dirname(this.pluginPath), this.manager.overridesDir)
        }

        if (this.manager.overridesDir) {
            // Plain .js file, installed mode - look in core folder for defaults,
            // install dir for overrides
            return this.manager.config.moduleConfig(packageRoot, this.manager.overridesDir)
        }

        // Plain .js file, git mode - just look in this folder
        return this.manager.config.moduleConfig(packageRoot)
    }

    registerHook(hookName, methodName, priority) {
        methodName = camelCaseMethod(methodName)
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
            order: this.manager._order++,
        })
        this.hooks[hookName] = this.hooks[hookName] || []
        this.hooks[hookName].push(methodName)

        this.manager.logdebug(`registered hook ${hookName} to ${this.name}.${methodName} priority ${priority}`)
    }

    register() {} // noop

    inherits(parentName) {
        const parentPlugin = this.manager._loadAndCompilePlugin(parentName)
        for (const method in parentPlugin) {
            if (!this[method]) {
                this[method] = parentPlugin[method]
            }
        }
        if (parentPlugin.register) {
            parentPlugin.register.call(this)
        }
        this.base[camelCaseMethod(parentName)] = parentPlugin
    }

    _makeCustomRequire() {
        return (module) => {
            if (this.hasPackageJson) {
                return require(module)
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

            return require(path.join(path.dirname(this.pluginPath), module))
        }
    }

    _getCode(piPath) {
        if (this.hasPackageJson) {
            let packageDir = path.dirname(piPath)
            if (/^win(32|64)/.test(process.platform)) {
                // escape the c:\path\back\slashes else they disappear
                packageDir = packageDir.replace(/\\/g, '\\\\')
            }
            return `const _p = require("${packageDir}"); for (const k in _p) { exports[k] = _p[k] }`
        }

        try {
            return `"use strict";${fs.readFileSync(piPath)}`
        } catch (err) {
            if (this.manager.config.get('smtp.ini').main.ignoreBadPlugins) {
                this.manager.logcrit(`Loading ${this.name} failed: ${err}`)
                return
            }
            throw `Loading plugin ${this.name} failed: ${err}`
        }
    }

    _compile() {
        const pp = this.pluginPath
        const code = this._getCode(pp)
        if (!code) return

        const sandbox = {
            require: this._makeCustomRequire(),
            __filename: pp,
            __dirname: path.dirname(pp),
            exports: this,
            fetch,
            clearTimeout,
            clearInterval,
            process,
            setInterval,
            setTimeout,
            Buffer,
            Math,
            server: this.manager.server,
            setImmediate,
        }
        if (this.hasPackageJson) {
            delete sandbox.__filename
        }
        constants.import(sandbox)
        try {
            vm.runInNewContext(code, sandbox, pp)
        } catch (err) {
            this.manager.logcrit(`compiling '${this.name}' failed`)
            if (this.manager.config.get('smtp.ini').main.ignoreBadPlugins) {
                this.manager.logcrit(`Loading '${this.name}' failed: ${err.message} - skipping`)
                return
            }
            throw err // default is to re-throw and stop Haraka
        }
    }
}

api.shutdownPlugins = function () {
    for (const i in this.registeredPlugins) {
        if (this.registeredPlugins[i].shutdown) {
            this.registeredPlugins[i].shutdown()
        }
    }
}

function pluginSearchPaths(prefix, name) {
    return [
        // Haraka/plugins/*.js
        path.resolve(prefix, 'plugins', `${name}.js`),

        // Haraka/node_modules/haraka-plugin-*/package.json
        path.resolve(prefix, 'node_modules', `haraka-plugin-${name}`, 'package.json'),

        // Explicit package names, including scoped TarakaMail plugins.
        path.resolve(prefix, 'node_modules', name, 'package.json'),

        // global node_modules/haraka-plugin-*/package.json
        path.resolve(prefix, '..', `haraka-plugin-${name}`, 'package.json'),
    ]
}

function getTimeout(name, manager = api) {
    let timeout = parseFloat(manager.config.get(`${name}.timeout`))
    if (isNaN(timeout)) {
        manager.logdebug(`no timeout in ${name}.timeout`)
        timeout = parseFloat(manager.config.get('plugin_timeout'))
    }
    if (isNaN(timeout)) {
        manager.logdebug('no timeout in plugin_timeout')
        timeout = 30
    }

    manager.logdebug(`plugin ${name} timeout is: ${timeout}s`)
    return timeout
}

logger.addLogMethods(Plugin)

const plugins = api

logger.addLogMethods(plugins, 'plugins')
logger.setPlugins(plugins)

plugins.Plugin = Plugin

plugins.setBuiltinPlugins = function (registry = {}) {
    this._builtinPluginLoaders.clear()
    this._builtinPluginModules.clear()
    for (const [name, loader] of Object.entries(registry)) this._builtinPluginLoaders.set(name, loader)
}

plugins.preloadBuiltinPlugins = async function () {
    await Promise.all(
        [...this._builtinPluginLoaders].map(async ([name, loader]) => {
            const loaded = await loader()
            this._builtinPluginModules.set(name, loaded.default ?? loaded)
        }),
    )
}

plugins.loadPlugins = async function (override) {
    this.logdebug('Loading')
    await this.preloadBuiltinPlugins()
    let pluginList
    if (override) {
        if (!Array.isArray(override)) override = [override]
        pluginList = override
    } else {
        pluginList = this.config.get('plugins', 'list')
    }

    for (let plugin of pluginList) {
        if (plugin.startsWith('haraka-plugin-')) plugin = plugin.substring(14)
        if (this.deprecated[plugin]) {
            this.lognotice(
                `${plugin} has been replaced by '${this.deprecated[plugin]}'. Please update config/plugins`,
            )
            await this.loadPlugin(this.deprecated[plugin])
        } else {
            await this.loadPlugin(plugin)
        }
    }

    this.pluginList = Object.keys(this.registeredPlugins)

    // Sort registered_hooks by priority
    for (const hook of Object.keys(this.registeredHooks)) {
        this.registeredHooks[hook].sort((a, b) => {
            if (a.priority < b.priority) return -1
            if (a.priority > b.priority) return 1
            if (a.priority == b.priority) {
                if (a.order > b.order) return 1
                return -1
            }
            return 0
        })
    }

    logger.dumpLogs() // now logging plugins are loaded.
}

plugins.deprecated = {
    'auth/auth_ldap': 'auth-ldap',
    backscatterer: 'dns-list',
    'connect.asn': 'asn',
    'connect.fcrdns': 'fcrdns',
    'connect.geoip': 'geoip',
    'connect.p0f': 'p0f',
    'connect.rdns_access': 'access',
    'data.nomsgid': 'headers',
    'data.noreceived': 'headers',
    'data.rfc5322_header_checks': 'headers',
    'data.headers': 'headers',
    dkimSign: 'dkim',
    dkimVerify: 'dkim',
    'data.uribl': 'uribl',
    dnsbl: 'dns-list',
    dnswl: 'dns-list',
    'log.syslog': 'syslog',
    'mail_from.access': 'access',
    'mail_from.blocklist': 'access',
    'mail_from.nobounces': 'bounce',
    maxUnrecognizedCommands: 'limit',
    rateLimit: 'limit',
    'rcpt_to.access': 'access',
    'rcpt_to.blocklist': 'access',
    'rcpt_to.ldap': 'rcpt-ldap',
    'rcpt_to.max_count': 'limit',
    'rcpt_to.qmail_deliverable': 'qmail-deliverable',
    'rdns.regexp': 'access',
    relayAcl: 'relay',
    relayAll: 'relay',
    relayForceRouting: 'relay',
}

plugins.loadPlugin = async function (name) {
    this.loginfo(`loading ${name}`)

    if (this._builtinPluginLoaders.has(name) && !this._builtinPluginModules.has(name)) {
        const loaded = await this._builtinPluginLoaders.get(name)()
        this._builtinPluginModules.set(name, loaded.default ?? loaded)
    }

    const plugin = this._loadAndCompilePlugin(name)
    if (plugin) {
        this._registerPlugin(plugin)
    }

    this.registeredPlugins[name] = plugin
}

// Set in server.js; initialized to empty object
// to prevent it from blowing up any unit tests.
plugins.server = { notes: {} }

plugins._loadAndCompilePlugin = function (name) {
    const plugin = new Plugin(name, this)
    if (plugin.isBuiltin) {
        const loaded = this._builtinPluginModules.get(plugin.name)
        if (!loaded) throw new Error(`Built-in plugin ${plugin.name} was not preloaded`)
        Object.assign(plugin, loaded)
        return plugin
    }
    if (!plugin.pluginPath) {
        const err = `Loading plugin ${plugin.name} failed: No plugin with this name found`
        if (this.config.get('smtp.ini').main.ignoreBadPlugins) {
            this.logcrit(err)
            return
        }
        throw err
    }
    plugin._compile()
    return plugin
}

plugins._registerPlugin = function (plugin) {
    plugin.register()

    // Register camel-cased hook methods while retaining snake_case SMTP hook IDs.
    for (const method in plugin) {
        const result = method.match(/^hook([A-Z]\w*)\b/)
        if (result) {
            plugin.registerHook(snakeCaseHook(result[1]), method)
        }
    }
}

plugins.runHooks = function (hook, object, params) {
    if (clientDisconnected(object) && !isRequiredHook(hook)) {
        object.logdebug(`aborting ${hook} hook`)
        return
    }

    if (hook !== 'log') object.logdebug(`running ${hook} hooks`)

    if (isRequiredHook(hook) && object.currentHook) {
        object.currentHook[2]() // call cancel function
    }

    if (!isRequiredHook(hook) && hook !== 'deny' && object.hooksToRun && object.hooksToRun.length) {
        throw new Error('We are already running hooks! Fatal error!')
    }

    if (hook === 'deny') {
        // Save the hooks_to_run list so that we can run any remaining
        // plugins on the previous hook once this hook is complete.
        object.savedHooksToRun = object.hooksToRun
    }
    object.hooksToRun = []

    if (this.registeredHooks[hook]) {
        for (const item of this.registeredHooks[hook]) {
            const plugin = this.registeredPlugins[item.plugin]
            object.hooksToRun.push([plugin, item.method])
        }
    }

    this.runNextHook(hook, object, params)
}

plugins.runNextHook = function (hook, object, params) {
    const manager = this
    if (clientDisconnected(object) && !isRequiredHook(hook)) {
        object.logdebug(`aborting ${hook} hook`)
        return
    }
    let calledOnce = false
    let timeoutId
    let timedOut = false
    let cancelled = false
    let item

    function cancel() {
        if (timeoutId) manager.scheduler.clearTimeout(timeoutId)
        cancelled = true
    }
    function callback(retval, msg) {
        if (timeoutId) manager.scheduler.clearTimeout(timeoutId)
        object.currentHook = null
        if (cancelled) return // This hook has been cancelled

        // Bail if client has disconnected
        if (clientDisconnected(object) && !isRequiredHook(hook)) {
            object.logdebug(`ignoring ${item[0].name} plugin callback`)
            return
        }
        if (calledOnce && hook !== 'log') {
            if (!timedOut) {
                object.logerror(`${item[0].name} plugin ran callback ` + `multiple times - ignoring subsequent calls`)
                // Write a stack trace to the log to aid debugging
                object.logerror(new Error().stack)
            }
            return
        }
        calledOnce = true
        if (!retval) retval = constants.cont

        logRunItem(item, hook, retval, object, params, msg)

        if (object.hooksToRun.length !== 0) {
            if (retval === constants.cont) {
                return manager.runNextHook(hook, object, params)
            }
            if (hook === 'connect_init' || hook === 'disconnect') {
                // these hooks ignore retval and always run for every plugin
                return manager.runNextHook(hook, object, params)
            }
        }

        const respondMethod = `${camelCaseMethod(hook)}Respond`
        if (item && isDenyRetval(retval) && hook.substring(0, 5) !== 'init_') {
            object.denyRespond = getDenyfn(manager, object, hook, params, retval, msg, respondMethod)
            manager.runHooks('deny', object, [retval, msg, item[0].name, item[1], params, hook])
        } else {
            object.hooksToRun = []
            object[respondMethod](retval, msg, params)
        }
    }

    if (!object.hooksToRun.length) return callback()

    // shift the next one off the stack and run it.
    item = object.hooksToRun.shift()
    item.push(cancel)

    if (hook !== 'log' && item[0].timeout) {
        timeoutId = manager.scheduler.setTimeout(() => {
            timedOut = true
            object.logcrit(`Plugin ${item[0].name} timed out on hook ${hook} - make sure it calls the callback`)
            callback(constants.denysoft, 'plugin timeout')
        }, item[0].timeout * 1000)
    }

    if (hook !== 'log') {
        object.logdebug(`running ${hook} hook in ${item[0].name} plugin`)
    }

    if (object.transaction?.notes.skipPlugins.includes(item[0].name)) {
        object.logdebug(`skipping ${item[0].name}_${hook} by request in notes`)
        return callback()
    }

    try {
        object.currentHook = item
        object.hook = hook
        item[0][item[1]].call(item[0], callback, object, params)
    } catch (err) {
        if (hook !== 'log') {
            object.logcrit(`Plugin ${item[0].name} failed: ${err.stack || err}`)
        }
        callback()
    }
}

function clientDisconnected(object) {
    if (object.constructor.name === 'Connection' && object.state >= constants.connection.state.DISCONNECTING) {
        object.logdebug('client has disconnected')
        return true
    }
    return false
}

function isRequiredHook(hook) {
    // Hooks that must always run
    switch (hook) {
        case 'reset_transaction':
        case 'disconnect':
        case 'log':
            return true
        default:
            return false
    }
}

function logRunItem(item, hook, retval, object, params, msg) {
    if (!item) return
    if (hook === 'log') return

    let log = 'logdebug'
    const isNotCont = retval !== constants.cont && logger.wouldLog(logger.LOGINFO)
    if (isNotCont) log = 'loginfo'
    if (isNotCont || logger.wouldLog(logger.LOGDEBUG)) {
        object[log]({
            hook,
            plugin: item[0].name,
            function: item[1],
            params: params ? (typeof params === 'string' ? params : params[0]) : '',
            retval: constants.translate(retval),
            msg: sanitize(msg),
        })
    }
}

function sanitize(msg) {
    if (!msg) return ''
    if (typeof msg === 'string') return msg
    if (typeof msg === 'object') {
        if (msg.constructor.name === 'DSN') return msg.reply
        const sanitized = { ...msg } // copy the message
        for (const priv of ['password', 'auth_pass']) {
            delete sanitized[priv]
        }
        return JSON.stringify(sanitized)
    }
    logger.logerror(`what is ${msg} (typeof ${typeof msg})?`)
}

function isDenyRetval(val) {
    switch (val) {
        case constants.deny:
        case constants.denysoft:
        case constants.denydisconnect:
        case constants.denysoftdisconnect:
            return true
    }
    return false
}

function getDenyfn(manager, object, hook, params, retval, msg, respondMethod) {
    return (denyRetval, denyMsg) => {
        switch (denyRetval) {
            case constants.ok:
                // Override rejection
                object.loginfo(`deny(soft?) overridden by deny hook${denyMsg ? ': deny_msg' : ''}`)
                // Restore hooks_to_run with saved copy so that
                // any other plugins on this hook can also run.
                if (object.savedHooksToRun.length > 0) {
                    object.hooksToRun = object.savedHooksToRun
                    manager.runNextHook(hook, object, params)
                } else {
                    object[respondMethod](constants.cont, denyMsg, params)
                }
                break
            default:
                object.savedHooksToRun = []
                object.hooksToRun = []
                object[respondMethod](retval, msg, params)
        }
    }
}

function addLifecycle(manager, platform) {
    manager.platform = platform
    manager.scheduler = manager.scheduler ?? {
        setTimeout: globalThis.setTimeout.bind(globalThis),
        clearTimeout: globalThis.clearTimeout.bind(globalThis),
    }
    manager._started = false
    manager._messageListener = (msg) => {
        if (msg?.event !== 'plugins.shutdown') return
        manager.loginfo('Shutting down')
        manager.shutdownPlugins()
    }
    manager.start = () => {
        if (manager._started) return manager
        manager.platform.on?.('message', manager._messageListener)
        manager._started = true
        return manager
    }
    manager.close = () => {
        if (!manager._started) return
        manager.platform.off?.('message', manager._messageListener)
        manager.shutdownPlugins()
        manager._started = false
    }
    return manager
}

export function createPluginManager(options = {}) {
    if (!path.isAbsolute(options.installRoot ?? '')) {
        throw new TypeError('createPluginManager requires an absolute installRoot')
    }
    if (!options.config) throw new TypeError('createPluginManager requires config')

    const manager = Object.create(api)
    Object.assign(manager, {
        config: options.config,
        installRoot: options.installRoot,
        overridesDir: options.overridesDir,
        pluginSearchRoots: [...(options.pluginSearchRoots ?? [])],
        server: options.server ?? { notes: {} },
        registeredHooks: {},
        registeredPlugins: {},
        pluginList: [],
        _order: 0,
        _builtinPluginLoaders: new Map(),
        _builtinPluginModules: new Map(),
        scheduler: options.scheduler,
        environment: options.environment ?? {},
    })
    for (const root of manager.pluginSearchRoots) {
        if (!path.isAbsolute(root)) throw new TypeError('pluginSearchRoots must contain absolute paths')
    }
    logger.addLogMethods(manager, 'plugins')
    return addLifecycle(manager, options.platform ?? process)
}

api.scheduler = {
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
}
addLifecycle(api, process)

export default api
const exportedConfig = api.config
export { exportedConfig as config }
const exportedPluginList = api.pluginList
export { exportedPluginList as pluginList }
const exportedRegisteredHooks = api.registeredHooks
export { exportedRegisteredHooks as registeredHooks }
const exportedRegisteredPlugins = api.registeredPlugins
export { exportedRegisteredPlugins as registeredPlugins }
const exportedShutdownPlugins = api.shutdownPlugins
export { exportedShutdownPlugins as shutdownPlugins }
