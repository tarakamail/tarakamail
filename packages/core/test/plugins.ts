import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/constants'
import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'
const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)
import * as testModule from 'vitest'
import strictModule from 'node:assert/strict'
import fsModule from 'node:fs'
import pathModule from 'node:path'
import os from 'node:os'
import { EventEmitter } from 'node:events'
import { createConfig } from '@tarakamail/config'
import pluginsModule, { createPluginManager } from '../src/plugins'

const testState = {}

const state = {}
'use strict'

const { describe, it, beforeEach, afterEach } = testModule
const assert = strictModule
const fs = fsModule
const path = pathModule

const plugin = pluginsModule

const piName = 'testPlugin'

/*

From: https://github.com/haraka/Haraka/pull/1278#issuecomment-172134064

    * Need to test installed mode + core mode
    * Need to test each variation of loading plugins
        INSTALLED MODE
            * Create test/installation/ with config/, plugins/, and node_modules
            * Plugin in <install_dir>/plugins/<name>.js
            * Plugin in <install_dir>/plugins/<name>/ with package.json
            * Plugin in <install_dir>/node_modules/<name>/ with package.json
        CORE MODE + INSTALLED MODE
            * Plugin in <core>/plugins/<name>.js
            * Plugin in <core>/plugins/<name>/ with package.json
            * Plugin in <core>/node_modules/<name>/ with package.json
    * Need to test conflict on name in various forms
        * Check plugins/<name>.js loads, not node_modules/<name>/package.json
        * Should be enough of a check(?)
    * Need to test plugin not existing
        * Check <bogus_name_guaranteed_to_not_exist> fails
    * Need to test plugin existing and failing to compile
        * Create bad plugin in test/installation/plugins/bad_plugin.js
    * Need to test plugin inheritance
        * Base plugin in test/installation/plugins/base_plugin.js
        * Real plugin in test/installation/plugins/inherits.js
        * Check base methods work
        * Check plugin.base.base_plugin is set/correct
    * Plugin timeouts (already tested)

*/

describe('plugin', () => {
    it('keeps two plugin managers and their lifecycle listeners isolated', async () => {
        const roots = await Promise.all([
            fs.promises.mkdtemp(path.join(os.tmpdir(), 'tarakamail-plugins-a-')),
            fs.promises.mkdtemp(path.join(os.tmpdir(), 'tarakamail-plugins-b-')),
        ])
        const configs = roots.map((configDir) => createConfig({ configDir, cache: false, watch: false }))
        const platforms = [new EventEmitter(), new EventEmitter()]
        const managers = configs.map((config, index) =>
            createPluginManager({
                installRoot: path.resolve(__dirname, '..'),
                config,
                platform: platforms[index],
                server: { notes: { instance: index } },
            }),
        )

        try {
            managers[0].set_builtin_plugins({
                isolated: async () => ({ register() { this.register_hook('connect', 'from_a') }, from_a() {} }),
            })
            managers[1].set_builtin_plugins({
                isolated: async () => ({ register() { this.register_hook('connect', 'from_b') }, from_b() {} }),
            })
            await Promise.all(managers.map((manager) => manager.load_plugins(['isolated'])))

            assert.equal(managers[0].registered_hooks.connect[0].method, 'from_a')
            assert.equal(managers[1].registered_hooks.connect[0].method, 'from_b')
            assert.notEqual(managers[0].registered_plugins.isolated, managers[1].registered_plugins.isolated)
            assert.equal(managers[0].server.notes.instance, 0)
            assert.equal(managers[1].server.notes.instance, 1)

            managers.forEach((manager) => manager.start())
            assert.equal(platforms[0].listenerCount('message'), 1)
            assert.equal(platforms[1].listenerCount('message'), 1)
            managers[0].close()
            assert.equal(platforms[0].listenerCount('message'), 0)
            assert.equal(platforms[1].listenerCount('message'), 1)
            managers[1].close()
        } finally {
            managers.forEach((manager) => manager.close())
            configs.forEach((config) => config.close())
            await Promise.all(roots.map((root) => fs.promises.rm(root, { recursive: true, force: true })))
        }
    })

    it('new Plugin() object', () => {
        const pi = new plugin.Plugin(piName)
        assert.ok(pi)
    })

    describe('get_timeout', () => {
        let tempDir
        let toPath
        let originalConfig
        beforeEach(async () => {
            tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'tarakamail-plugin-timeout-'))
            toPath = path.join(tempDir, `${piName}.timeout`)
            originalConfig = plugin.config
            plugin.config = createConfig({ configDir: tempDir, cache: false, watch: false })
        })
        afterEach(async () => {
            plugin.config.close()
            plugin.config = originalConfig
            await fs.promises.rm(tempDir, { recursive: true, force: true })
        })
        for (const [value, expected] of [['0', 0], ['3', 3], ['60', 60], ['apple', 30]]) {
            it(`${expected}s${value === 'apple' ? ' default (overrides NaN)' : ''}`, async () => {
                await fs.promises.writeFile(toPath, value)
                state.plugin = new plugin.Plugin(piName)
                assert.equal(state.plugin.timeout, expected)
            })
        }
    })

    describe('plugin_paths', () => {
        beforeEach(() => {
            plugin.pluginSearchRoots = []
            plugin.overridesDir = undefined
        })

        afterEach(() => {
            plugin.pluginSearchRoots = []
            plugin.overridesDir = undefined
        })

        it('CORE plugin: (tls)', () => {
            plugin.set_builtin_plugins({ tls: async () => ({}) })
            try {
                const p = new plugin.Plugin('tls')
                assert.equal(p.plugin_path, 'builtin:tls')
            } finally {
                plugin.set_builtin_plugins({})
            }
        })

        it('INSTALLED override: (tls)', () => {
            plugin.pluginSearchRoots = [path.resolve(__dirname, 'installation')]
            plugin.overridesDir = path.resolve(__dirname, 'installation')

            const p = new plugin.Plugin('tls')

            assert.equal(p.plugin_path, path.resolve(__dirname, 'installation', 'plugins', 'tls.js'))
        })

        it('INSTALLED node_modules package plugin: (test-plugin)', () => {
            plugin.pluginSearchRoots = [path.resolve(__dirname, 'installation')]
            plugin.overridesDir = path.resolve(__dirname, 'installation')

            const p = new plugin.Plugin('test-plugin')

            assert.equal(
                p.plugin_path,
                path.resolve(__dirname, 'installation', 'node_modules', 'test-plugin', 'package.json'),
            )
            assert.ok(p.hasPackageJson)
            try {
                p._compile()
                assert.ok(true, 'compiles OK')
            } catch (e) {
                console.error(e.stack)
                assert.ok(false, 'compiles OK')
            }
        })

        it('CORE package plugin: redis', () => {
            const p = new plugin.Plugin('@tarakamail/plugin-redis')

            assert.equal(
                p.plugin_path,
                path.resolve(__dirname, '..', 'node_modules', '@tarakamail/plugin-redis', 'package.json'),
            )
            assert.ok(p.hasPackageJson)
        })

        it('plugins overrides node_modules', () => {
            plugin.pluginSearchRoots = [path.resolve(__dirname, 'installation')]
            plugin.overridesDir = path.resolve(__dirname, 'installation')

            const p = new plugin.Plugin('load_first')

            assert.equal(p.plugin_path, path.resolve(__dirname, 'installation', 'plugins', 'load_first.js'))
            try {
                p._compile()
                assert.ok(true, 'compiles OK')
            } catch (e) {
                console.error(e.stack)
                assert.ok(false, 'compiles OK')
            }
            assert.ok(p.loaded_first)
        })

        it('INSTALLED plugins folder plugin: (folder_plugin)', () => {
            plugin.pluginSearchRoots = [path.resolve(__dirname, 'installation')]
            plugin.overridesDir = path.resolve(__dirname, 'installation')

            const p = new plugin.Plugin('folder_plugin')

            assert.equal(
                p.plugin_path,
                path.resolve(__dirname, 'installation', 'plugins', 'folder_plugin', 'package.json'),
            )
            assert.ok(p.hasPackageJson)
            try {
                p._compile()
                assert.ok(true, 'compiles OK')
            } catch (e) {
                console.error(e.stack)
                assert.ok(false, 'compiles OK')
            }
        })

        it('Inheritance: (inherits)', () => {
            plugin.pluginSearchRoots = [path.resolve(__dirname, 'installation')]
            plugin.overridesDir = path.resolve(__dirname, 'installation')

            const p = new plugin.Plugin('inherits')

            assert.equal(p.plugin_path, path.resolve(__dirname, 'installation', 'plugins', 'inherits.js'))
            try {
                p._compile()
                assert.ok(true, 'compiles OK')
            } catch (e) {
                console.error(e.stack)
                assert.ok(false, 'compiles OK')
            }
            p.register()
            assert.ok(p.base.base_plugin)
        })
    })

    describe('plugin_config', () => {
        beforeEach(() => {
            plugin.pluginSearchRoots = []
            plugin.overridesDir = undefined
        })

        afterEach(() => {
            plugin.pluginSearchRoots = []
            plugin.overridesDir = undefined
        })

        it('CORE plugin: (tls)', () => {
            plugin.set_builtin_plugins({ tls: async () => ({}) })
            try {
                const p = new plugin.Plugin('tls')
                assert.equal(p.config.root_path, path.resolve(__dirname, '..', 'config'))
                assert.equal(p.config.overrides_path, undefined)
            } finally {
                plugin.set_builtin_plugins({})
            }
        })

        it('INSTALLED override: (tls)', () => {
            plugin.pluginSearchRoots = [path.resolve(__dirname, 'installation')]
            plugin.overridesDir = path.resolve(__dirname, 'installation')

            const p = new plugin.Plugin('tls')

            assert.equal(p.config.root_path, path.resolve(__dirname, '..', 'config'))
            assert.equal(p.config.overrides_path, path.resolve(__dirname, 'installation', 'config'))
            const tls_ini = p.config.get('tls.ini')
            assert.equal(tls_ini.main.ciphers, 'test')
        })

        it('INSTALLED node_modules package plugin: (test-plugin)', () => {
            plugin.pluginSearchRoots = [path.resolve(__dirname, 'installation')]
            plugin.overridesDir = path.resolve(__dirname, 'installation')

            const p = new plugin.Plugin('test-plugin')

            assert.equal(
                p.config.root_path,
                path.resolve(__dirname, 'installation', 'node_modules', 'test-plugin', 'config'),
            )
            assert.equal(p.config.overrides_path, path.resolve(__dirname, 'installation', 'config'))
        })
    })

    describe('built-in ESM registry', () => {
        afterEach(() => {
            plugin.set_builtin_plugins({})
            plugin.registered_plugins = {}
            plugin.registered_hooks = {}
            plugin.plugin_list = []
        })

        it('preloads inheritance and preserves priority hook ordering', async () => {
            const base = {
                register() {
                    this.register_hook('connect', 'base_hook', 10)
                },
                base_hook() {},
                inherited_method() {
                    return 'inherited'
                },
            }
            const child = {
                register() {
                    this.inherits('base')
                    this.register_hook('connect', 'child_hook', 20)
                },
                child_hook() {},
            }

            plugin.set_builtin_plugins({
                base: async () => ({ default: base, ...base }),
                child: async () => ({ default: child, ...child }),
            })
            await plugin.load_plugins(['child'])

            assert.equal(plugin.registered_plugins.child.plugin_path, 'builtin:child')
            assert.equal(plugin.registered_plugins.child.inherited_method(), 'inherited')
            assert.ok(plugin.registered_plugins.child.base.base)
            assert.deepEqual(
                plugin.registered_hooks.connect.map(({ method, priority }) => [method, priority]),
                [
                    ['base_hook', 10],
                    ['child_hook', 20],
                ],
            )
        })

        it('keeps the established missing-plugin error', async () => {
            let error
            try {
                await plugin.load_plugin('optional-plugin-that-is-not-installed')
            } catch (caught) {
                error = caught
            }
            assert.match(String(error), /No plugin with this name found/)
        })
    })
})
