const api = {}
import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
import fsModule from 'node:fs'
import pathModule from 'node:path'
import vmModule from 'node:vm'
import configModule from '@tarakamail/config'
import constantsModule from '@tarakamail/constants'
import loggerModule from './logger'
const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)




// load all defined plugins

// node built-ins
const fs = fsModule
const path = pathModule
const vm = vmModule
const packageRoot = path.resolve(__dirname, '..')

// npm modules
api.config = configModule.module_config(packageRoot)
const constants = constantsModule

// local modules
const logger = loggerModule

api.registered_hooks = {}
api.registered_plugins = {}
api.plugin_list = []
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
        this.timeout = get_timeout(name, manager)
        this._get_plugin_path()
        this.config = this._get_config()
        this.hooks = {}
    }

    haraka_require(name) {
        return require(`./${name}`)
    }

    _get_plugin_path() {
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
            this.plugin_path = `builtin:${name}`
            return
        }

        let paths = []
        for (const searchRoot of this.manager.pluginSearchRoots ?? []) {
            // Installed mode - started via bin/haraka
            paths = [...paths, ...plugin_search_paths(searchRoot, name)]

            // permit local "folder" plugins (/$name/package.json) (see #1649)
            paths.push(
                path.resolve(searchRoot, 'plugins', name, 'package.json'),
                path.resolve(searchRoot, 'node_modules', name, 'package.json'),
            )
        }

        // development mode
        paths = [...paths, ...plugin_search_paths(this.manager.installRoot, name)]
        for (const pp of paths) {
            if (this.plugin_path) continue
            try {
                fs.statSync(pp)
                this.plugin_path = pp
                if (path.basename(pp) === 'package.json') {
                    this.hasPackageJson = true
                }
            } catch (ignore) {}
        }
    }

    _get_config() {
        if (this.isBuiltin) {
            return this.manager.config.module_config(packageRoot, this.manager.overridesDir)
        }
        if (this.hasPackageJson) {
            // It's a package/folder plugin - look in plugin folder for defaults,
            // haraka/config folder for overrides
            return this.manager.config.module_config(path.dirname(this.plugin_path), this.manager.overridesDir)
        }

        if (this.manager.overridesDir) {
            // Plain .js file, installed mode - look in core folder for defaults,
            // install dir for overrides
            return this.manager.config.module_config(packageRoot, this.manager.overridesDir)
        }

        // Plain .js file, git mode - just look in this folder
        return this.manager.config.module_config(packageRoot)
    }

    register_hook(hook_name, method_name, priority) {
        priority = parseInt(priority)
        if (!priority) priority = 0
        if (priority > 100) priority = 100
        if (priority < -100) priority = -100

        if (!Array.isArray(this.manager.registered_hooks[hook_name])) {
            this.manager.registered_hooks[hook_name] = []
        }
        this.manager.registered_hooks[hook_name].push({
            plugin: this.name,
            method: method_name,
            priority,
            timeout: this.timeout,
            order: this.manager._order++,
        })
        this.hooks[hook_name] = this.hooks[hook_name] || []
        this.hooks[hook_name].push(method_name)

        this.manager.logdebug(`registered hook ${hook_name} to ${this.name}.${method_name} priority ${priority}`)
    }

    register() {} // noop

    inherits(parent_name) {
        const parent_plugin = this.manager._load_and_compile_plugin(parent_name)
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

            return require(path.join(path.dirname(this.plugin_path), module))
        }
    }

    _get_code(pi_path) {
        if (this.hasPackageJson) {
            let packageDir = path.dirname(pi_path)
            if (/^win(32|64)/.test(process.platform)) {
                // escape the c:\path\back\slashes else they disappear
                packageDir = packageDir.replace(/\\/g, '\\\\')
            }
            return `const _p = require("${packageDir}"); for (const k in _p) { exports[k] = _p[k] }`
        }

        try {
            return `"use strict";${fs.readFileSync(pi_path)}`
        } catch (err) {
            if (this.manager.config.get('smtp.ini').main.ignore_bad_plugins) {
                this.manager.logcrit(`Loading ${this.name} failed: ${err}`)
                return
            }
            throw `Loading plugin ${this.name} failed: ${err}`
        }
    }

    _compile() {
        const pp = this.plugin_path
        const code = this._get_code(pp)
        if (!code) return

        const sandbox = {
            require: this._make_custom_require(),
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
            if (this.manager.config.get('smtp.ini').main.ignore_bad_plugins) {
                this.manager.logcrit(`Loading '${this.name}' failed: ${err.message} - skipping`)
                return
            }
            throw err // default is to re-throw and stop Haraka
        }
    }
}

api.shutdown_plugins = function () {
    for (const i in this.registered_plugins) {
        if (this.registered_plugins[i].shutdown) {
            this.registered_plugins[i].shutdown()
        }
    }
}

function plugin_search_paths(prefix, name) {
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

function get_timeout(name, manager = api) {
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

logger.add_log_methods(Plugin)

const plugins = api

logger.add_log_methods(plugins, 'plugins')
logger.set_plugins(plugins)

plugins.Plugin = Plugin

plugins.set_builtin_plugins = function (registry = {}) {
    this._builtinPluginLoaders.clear()
    this._builtinPluginModules.clear()
    for (const [name, loader] of Object.entries(registry)) this._builtinPluginLoaders.set(name, loader)
}

plugins.preload_builtin_plugins = async function () {
    await Promise.all(
        [...this._builtinPluginLoaders].map(async ([name, loader]) => {
            const loaded = await loader()
            this._builtinPluginModules.set(name, loaded.default ?? loaded)
        }),
    )
}

plugins.load_plugins = async function (override) {
    this.logdebug('Loading')
    await this.preload_builtin_plugins()
    let plugin_list
    if (override) {
        if (!Array.isArray(override)) override = [override]
        plugin_list = override
    } else {
        plugin_list = this.config.get('plugins', 'list')
    }

    for (let plugin of plugin_list) {
        if (plugin.startsWith('haraka-plugin-')) plugin = plugin.substring(14)
        if (this.deprecated[plugin]) {
            this.lognotice(
                `${plugin} has been replaced by '${this.deprecated[plugin]}'. Please update config/plugins`,
            )
            await this.load_plugin(this.deprecated[plugin])
        } else {
            await this.load_plugin(plugin)
        }
    }

    this.plugin_list = Object.keys(this.registered_plugins)

    // Sort registered_hooks by priority
    for (const hook of Object.keys(this.registered_hooks)) {
        this.registered_hooks[hook].sort((a, b) => {
            if (a.priority < b.priority) return -1
            if (a.priority > b.priority) return 1
            if (a.priority == b.priority) {
                if (a.order > b.order) return 1
                return -1
            }
            return 0
        })
    }

    logger.dump_logs() // now logging plugins are loaded.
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
    dkim_sign: 'dkim',
    dkim_verify: 'dkim',
    'data.uribl': 'uribl',
    dnsbl: 'dns-list',
    dnswl: 'dns-list',
    'log.syslog': 'syslog',
    'mail_from.access': 'access',
    'mail_from.blocklist': 'access',
    'mail_from.nobounces': 'bounce',
    max_unrecognized_commands: 'limit',
    rate_limit: 'limit',
    'rcpt_to.access': 'access',
    'rcpt_to.blocklist': 'access',
    'rcpt_to.ldap': 'rcpt-ldap',
    'rcpt_to.max_count': 'limit',
    'rcpt_to.qmail_deliverable': 'qmail-deliverable',
    'rdns.regexp': 'access',
    relay_acl: 'relay',
    relay_all: 'relay',
    relay_force_routing: 'relay',
}

plugins.load_plugin = async function (name) {
    this.loginfo(`loading ${name}`)

    if (this._builtinPluginLoaders.has(name) && !this._builtinPluginModules.has(name)) {
        const loaded = await this._builtinPluginLoaders.get(name)()
        this._builtinPluginModules.set(name, loaded.default ?? loaded)
    }

    const plugin = this._load_and_compile_plugin(name)
    if (plugin) {
        this._register_plugin(plugin)
    }

    this.registered_plugins[name] = plugin
}

// Set in server.js; initialized to empty object
// to prevent it from blowing up any unit tests.
plugins.server = { notes: {} }

plugins._load_and_compile_plugin = function (name) {
    const plugin = new Plugin(name, this)
    if (plugin.isBuiltin) {
        const loaded = this._builtinPluginModules.get(plugin.name)
        if (!loaded) throw new Error(`Built-in plugin ${plugin.name} was not preloaded`)
        Object.assign(plugin, loaded)
        return plugin
    }
    if (!plugin.plugin_path) {
        const err = `Loading plugin ${plugin.name} failed: No plugin with this name found`
        if (this.config.get('smtp.ini').main.ignore_bad_plugins) {
            this.logcrit(err)
            return
        }
        throw err
    }
    plugin._compile()
    return plugin
}

plugins._register_plugin = function (plugin) {
    plugin.register()

    // register any hook_blah methods.
    for (const method in plugin) {
        const result = method.match(/^hook_(\w+)\b/)
        if (result) {
            plugin.register_hook(result[1], method)
        }
    }
}

plugins.run_hooks = function (hook, object, params) {
    if (client_disconnected(object) && !is_required_hook(hook)) {
        object.logdebug(`aborting ${hook} hook`)
        return
    }

    if (hook !== 'log') object.logdebug(`running ${hook} hooks`)

    if (is_required_hook(hook) && object.current_hook) {
        object.current_hook[2]() // call cancel function
    }

    if (!is_required_hook(hook) && hook !== 'deny' && object.hooks_to_run && object.hooks_to_run.length) {
        throw new Error('We are already running hooks! Fatal error!')
    }

    if (hook === 'deny') {
        // Save the hooks_to_run list so that we can run any remaining
        // plugins on the previous hook once this hook is complete.
        object.saved_hooks_to_run = object.hooks_to_run
    }
    object.hooks_to_run = []

    if (this.registered_hooks[hook]) {
        for (const item of this.registered_hooks[hook]) {
            const plugin = this.registered_plugins[item.plugin]
            object.hooks_to_run.push([plugin, item.method])
        }
    }

    this.run_next_hook(hook, object, params)
}

plugins.run_next_hook = function (hook, object, params) {
    const manager = this
    if (client_disconnected(object) && !is_required_hook(hook)) {
        object.logdebug(`aborting ${hook} hook`)
        return
    }
    let called_once = false
    let timeout_id
    let timed_out = false
    let cancelled = false
    let item

    function cancel() {
        if (timeout_id) manager.scheduler.clearTimeout(timeout_id)
        cancelled = true
    }
    function callback(retval, msg) {
        if (timeout_id) manager.scheduler.clearTimeout(timeout_id)
        object.current_hook = null
        if (cancelled) return // This hook has been cancelled

        // Bail if client has disconnected
        if (client_disconnected(object) && !is_required_hook(hook)) {
            object.logdebug(`ignoring ${item[0].name} plugin callback`)
            return
        }
        if (called_once && hook !== 'log') {
            if (!timed_out) {
                object.logerror(`${item[0].name} plugin ran callback ` + `multiple times - ignoring subsequent calls`)
                // Write a stack trace to the log to aid debugging
                object.logerror(new Error().stack)
            }
            return
        }
        called_once = true
        if (!retval) retval = constants.cont

        log_run_item(item, hook, retval, object, params, msg)

        if (object.hooks_to_run.length !== 0) {
            if (retval === constants.cont) {
                return manager.run_next_hook(hook, object, params)
            }
            if (hook === 'connect_init' || hook === 'disconnect') {
                // these hooks ignore retval and always run for every plugin
                return manager.run_next_hook(hook, object, params)
            }
        }

        const respond_method = `${hook}_respond`
        if (item && is_deny_retval(retval) && hook.substring(0, 5) !== 'init_') {
            object.deny_respond = get_denyfn(manager, object, hook, params, retval, msg, respond_method)
            manager.run_hooks('deny', object, [retval, msg, item[0].name, item[1], params, hook])
        } else {
            object.hooks_to_run = []
            object[respond_method](retval, msg, params)
        }
    }

    if (!object.hooks_to_run.length) return callback()

    // shift the next one off the stack and run it.
    item = object.hooks_to_run.shift()
    item.push(cancel)

    if (hook !== 'log' && item[0].timeout) {
        timeout_id = manager.scheduler.setTimeout(() => {
            timed_out = true
            object.logcrit(`Plugin ${item[0].name} timed out on hook ${hook} - make sure it calls the callback`)
            callback(constants.denysoft, 'plugin timeout')
        }, item[0].timeout * 1000)
    }

    if (hook !== 'log') {
        object.logdebug(`running ${hook} hook in ${item[0].name} plugin`)
    }

    if (object.transaction?.notes.skip_plugins.includes(item[0].name)) {
        object.logdebug(`skipping ${item[0].name}_${hook} by request in notes`)
        return callback()
    }

    try {
        object.current_hook = item
        object.hook = hook
        item[0][item[1]].call(item[0], callback, object, params)
    } catch (err) {
        if (hook !== 'log') {
            object.logcrit(`Plugin ${item[0].name} failed: ${err.stack || err}`)
        }
        callback()
    }
}

function client_disconnected(object) {
    if (object.constructor.name === 'Connection' && object.state >= constants.connection.state.DISCONNECTING) {
        object.logdebug('client has disconnected')
        return true
    }
    return false
}

function is_required_hook(hook) {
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

function log_run_item(item, hook, retval, object, params, msg) {
    if (!item) return
    if (hook === 'log') return

    let log = 'logdebug'
    const is_not_cont = retval !== constants.cont && logger.would_log(logger.LOGINFO)
    if (is_not_cont) log = 'loginfo'
    if (is_not_cont || logger.would_log(logger.LOGDEBUG)) {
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

function is_deny_retval(val) {
    switch (val) {
        case constants.deny:
        case constants.denysoft:
        case constants.denydisconnect:
        case constants.denysoftdisconnect:
            return true
    }
    return false
}

function get_denyfn(manager, object, hook, params, retval, msg, respond_method) {
    return (deny_retval, deny_msg) => {
        switch (deny_retval) {
            case constants.ok:
                // Override rejection
                object.loginfo(`deny(soft?) overridden by deny hook${deny_msg ? ': deny_msg' : ''}`)
                // Restore hooks_to_run with saved copy so that
                // any other plugins on this hook can also run.
                if (object.saved_hooks_to_run.length > 0) {
                    object.hooks_to_run = object.saved_hooks_to_run
                    manager.run_next_hook(hook, object, params)
                } else {
                    object[respond_method](constants.cont, deny_msg, params)
                }
                break
            default:
                object.saved_hooks_to_run = []
                object.hooks_to_run = []
                object[respond_method](retval, msg, params)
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
        manager.shutdown_plugins()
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
        manager.shutdown_plugins()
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
        registered_hooks: {},
        registered_plugins: {},
        plugin_list: [],
        _order: 0,
        _builtinPluginLoaders: new Map(),
        _builtinPluginModules: new Map(),
        scheduler: options.scheduler,
        environment: options.environment ?? {},
    })
    for (const root of manager.pluginSearchRoots) {
        if (!path.isAbsolute(root)) throw new TypeError('pluginSearchRoots must contain absolute paths')
    }
    logger.add_log_methods(manager, 'plugins')
    return addLifecycle(manager, options.platform ?? process)
}

api.scheduler = {
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
}
addLifecycle(api, process)

export default api
const exported_config = api.config
export { exported_config as config }
const exported_plugin_list = api.plugin_list
export { exported_plugin_list as plugin_list }
const exported_registered_hooks = api.registered_hooks
export { exported_registered_hooks as registered_hooks }
const exported_registered_plugins = api.registered_plugins
export { exported_registered_plugins as registered_plugins }
const exported_shutdown_plugins = api.shutdown_plugins
export { exported_shutdown_plugins as shutdown_plugins }
