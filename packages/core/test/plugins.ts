import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'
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
        * Base plugin in test/installation/plugins/base-plugin.js
        * Real plugin in test/installation/plugins/inherits.js
        * Check base methods work
        * Check plugin.base.base-plugin is set/correct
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
            managers[0].setBuiltinPlugins({
                isolated: async () => ({ register() { this.registerHook('connect', 'from_a') }, fromA() {} }),
            })
            managers[1].setBuiltinPlugins({
                isolated: async () => ({ register() { this.registerHook('connect', 'from_b') }, fromB() {} }),
            })
            await Promise.all(managers.map((manager) => manager.loadPlugins(['isolated'])))

            assert.equal(managers[0].registeredHooks.connect[0].method, 'fromA')
            assert.equal(managers[1].registeredHooks.connect[0].method, 'fromB')
            assert.notEqual(managers[0].registeredPlugins.isolated, managers[1].registeredPlugins.isolated)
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
            plugin.setBuiltinPlugins({ tls: async () => ({}) })
            try {
                const p = new plugin.Plugin('tls')
                assert.equal(p.pluginPath, 'builtin:tls')
            } finally {
                plugin.setBuiltinPlugins({})
            }
        })

        it('INSTALLED override: (tls)', () => {
            plugin.pluginSearchRoots = [path.resolve(__dirname, 'installation')]
            plugin.overridesDir = path.resolve(__dirname, 'installation')

            const p = new plugin.Plugin('tls')

            assert.equal(p.pluginPath, path.resolve(__dirname, 'installation', 'plugins', 'tls.js'))
        })

        it('INSTALLED node_modules package plugin: (test-plugin)', async () => {
            plugin.pluginSearchRoots = [path.resolve(__dirname, 'installation')]
            plugin.overridesDir = path.resolve(__dirname, 'installation')

            const p = new plugin.Plugin('test-plugin')

            assert.equal(
                p.pluginPath,
                path.resolve(__dirname, 'installation', 'node_modules', 'test-plugin', 'package.json'),
            )
            assert.ok(p.hasPackageJson)
            try {
                // CJS package loaded through native import() interop
                await plugin.loadPlugin('test-plugin')
                assert.ok(true, 'loads OK')
            } catch (e) {
                console.error(e.stack)
                assert.ok(false, 'loads OK')
            }
            const loaded = plugin.registeredPlugins['test-plugin']
            assert.equal(loaded.interopMarker, true)
            delete plugin.registeredPlugins['test-plugin']
        })

        it('CORE package plugin: tls', () => {
            const p = new plugin.Plugin('@tarakamail/plugin-tls')

            assert.equal(
                p.pluginPath,
                path.resolve(__dirname, '..', 'node_modules', '@tarakamail/plugin-tls', 'package.json'),
            )
            assert.ok(p.hasPackageJson)
        })

        it('plugins overrides node_modules', async () => {
            plugin.pluginSearchRoots = [path.resolve(__dirname, 'installation')]
            plugin.overridesDir = path.resolve(__dirname, 'installation')

            const p = new plugin.Plugin('load-first')

            assert.equal(p.pluginPath, path.resolve(__dirname, 'installation', 'plugins', 'load-first.js'))
            try {
                // ESM file plugin loaded through native dynamic import()
                await plugin.loadPlugin('load-first')
                assert.ok(true, 'loads OK')
            } catch (e) {
                console.error(e.stack)
                assert.ok(false, 'loads OK')
            }
            assert.equal(plugin.registeredPlugins['load-first'].loadedFirst, true)
            delete plugin.registeredPlugins['load-first']
        })

        it('INSTALLED plugins folder plugin: (folder-plugin)', async () => {
            plugin.pluginSearchRoots = [path.resolve(__dirname, 'installation')]
            plugin.overridesDir = path.resolve(__dirname, 'installation')

            const p = new plugin.Plugin('folder-plugin')

            assert.equal(
                p.pluginPath,
                path.resolve(__dirname, 'installation', 'plugins', 'folder-plugin', 'package.json'),
            )
            assert.ok(p.hasPackageJson)
            try {
                // CJS folder package loaded through native import() interop
                await plugin.loadPlugin('folder-plugin')
                assert.ok(true, 'loads OK')
            } catch (e) {
                console.error(e.stack)
                assert.ok(false, 'loads OK')
            }
            delete plugin.registeredPlugins['folder-plugin']
        })

        it('Inheritance: (inherits)', async () => {
            plugin.pluginSearchRoots = [path.resolve(__dirname, 'installation')]
            plugin.overridesDir = path.resolve(__dirname, 'installation')

            const p = new plugin.Plugin('inherits')

            assert.equal(p.pluginPath, path.resolve(__dirname, 'installation', 'plugins', 'inherits.js'))
            try {
                // file-plugin parents require an async register() that awaits inherits()
                await plugin.loadPlugin('inherits')
                assert.ok(true, 'loads OK')
            } catch (e) {
                console.error(e.stack)
                assert.ok(false, 'loads OK')
            }
            const loaded = plugin.registeredPlugins.inherits
            assert.ok(loaded.base.basePlugin)
            assert.equal(loaded.checkTheBase(), 'base')
            assert.equal(loaded.mainPluginMethod(), 'main')
            delete plugin.registeredPlugins.inherits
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
            plugin.setBuiltinPlugins({ tls: async () => ({}) })
            try {
                const p = new plugin.Plugin('tls')
                assert.equal(p.config.rootPath, path.resolve(__dirname, '..', 'config'))
                assert.equal(p.config.overridesPath, undefined)
            } finally {
                plugin.setBuiltinPlugins({})
            }
        })

        it('INSTALLED override: (tls)', () => {
            plugin.pluginSearchRoots = [path.resolve(__dirname, 'installation')]
            plugin.overridesDir = path.resolve(__dirname, 'installation')

            const p = new plugin.Plugin('tls')

            assert.equal(p.config.rootPath, path.resolve(__dirname, '..', 'config'))
            assert.equal(p.config.overridesPath, path.resolve(__dirname, 'installation', 'config'))
            const tlsIni = p.config.get('tls.ini')
            assert.equal(tlsIni.main.ciphers, 'test')
        })

        it('INSTALLED node_modules package plugin: (test-plugin)', () => {
            plugin.pluginSearchRoots = [path.resolve(__dirname, 'installation')]
            plugin.overridesDir = path.resolve(__dirname, 'installation')

            const p = new plugin.Plugin('test-plugin')

            assert.equal(
                p.config.rootPath,
                path.resolve(__dirname, 'installation', 'node_modules', 'test-plugin', 'config'),
            )
            assert.equal(p.config.overridesPath, path.resolve(__dirname, 'installation', 'config'))
        })
    })

    describe('built-in ESM registry', () => {
        afterEach(() => {
            plugin.setBuiltinPlugins({})
            plugin.registeredPlugins = {}
            plugin.registeredHooks = {}
            plugin.pluginList = []
        })

        it('preloads inheritance and preserves priority hook ordering', async () => {
            const base = {
                register() {
                    this.registerHook('connect', 'base_hook', 10)
                },
                baseHook() {},
                inheritedMethod() {
                    return 'inherited'
                },
            }
            const child = {
                register() {
                    this.inherits('base')
                    this.registerHook('connect', 'child_hook', 20)
                },
                childHook() {},
            }

            plugin.setBuiltinPlugins({
                base: async () => ({ default: base, ...base }),
                child: async () => ({ default: child, ...child }),
            })
            await plugin.loadPlugins(['child'])

            assert.equal(plugin.registeredPlugins.child.pluginPath, 'builtin:child')
            assert.equal(plugin.registeredPlugins.child.inheritedMethod(), 'inherited')
            assert.ok(plugin.registeredPlugins.child.base.base)
            assert.deepEqual(
                plugin.registeredHooks.connect.map(({ method, priority }) => [method, priority]),
                [
                    ['baseHook', 10],
                    ['childHook', 20],
                ],
            )
        })

        it('keeps the established missing-plugin error', async () => {
            let error
            try {
                await plugin.loadPlugin('optional-plugin-that-is-not-installed')
            } catch (caught) {
                error = caught
            }
            assert.match(String(error), /No plugin with this name found/)
        })
    })

    describe('fault-tolerant built-in preloading', () => {
        afterEach(() => {
            plugin.setBuiltinPlugins({})
            plugin.registeredPlugins = {}
            plugin.registeredHooks = {}
            plugin.pluginList = []
        })

        it('keeps loading other plugins when one built-in import throws', async () => {
            const boom = new Error('stale native module')
            plugin.setBuiltinPlugins({
                broken: async () => {
                    throw boom
                },
                good: async () => ({ register() {} }),
            })
            // must not reject despite the broken loader
            await plugin.preloadBuiltinPlugins()

            assert.match(String(plugin._builtinPreloadFailures.get('broken')), /stale native module/)
            assert.ok(plugin._builtinPluginModules.get('good'))

            await plugin.loadPlugin('good')
            assert.ok(plugin.registeredPlugins.good)
        })

        it('fails the configured plugin whose preload failed', async () => {
            const boom = new Error('stale native module')
            plugin.setBuiltinPlugins({
                broken: async () => {
                    throw boom
                },
            })
            await plugin.preloadBuiltinPlugins()

            await assert.rejects(
                () => plugin.loadPlugin('broken'),
                /Loading plugin broken failed: .*stale native module/,
            )
            delete plugin.registeredPlugins.broken
        })

        it('skips a configured-but-failed plugin under ignoreBadPlugins', async () => {
            const boom = new Error('stale native module')
            plugin.setBuiltinPlugins({
                broken: async () => {
                    throw boom
                },
            })
            await plugin.preloadBuiltinPlugins()

            const tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'tarakamail-ignore-bad-plugins-'))
            await fs.promises.writeFile(path.join(tempDir, 'smtp.ini'), '[main]\nignore_bad_plugins=true\n')
            const originalConfig = plugin.config
            plugin.config = createConfig({ configDir: tempDir, cache: false, watch: false })
            try {
                await plugin.loadPlugin('broken')
                assert.equal(plugin.registeredPlugins.broken, undefined)
            } finally {
                plugin.config.close()
                plugin.config = originalConfig
                await fs.promises.rm(tempDir, { recursive: true, force: true })
            }
        })

        it('injects context as instance properties on natively loaded plugins', async () => {
            plugin.pluginSearchRoots = [path.resolve(__dirname, 'installation')]
            plugin.overridesDir = path.resolve(__dirname, 'installation')
            try {
                await plugin.loadPlugin('inherits')
                const loaded = plugin.registeredPlugins.inherits
                assert.equal(loaded.server, plugin.server)
                assert.equal(loaded.environment, plugin.environment)
                assert.ok(loaded.config)
            } finally {
                delete plugin.registeredPlugins.inherits
                plugin.pluginSearchRoots = []
                plugin.overridesDir = undefined
            }
        })
    })
})
