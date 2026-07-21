import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'

const root = path.resolve(import.meta.dirname, '..')
const checkOnly = process.argv.includes('--check')
const pluginMap = JSON.parse(fs.readFileSync(path.join(root, 'plugins/plugin-map.json'), 'utf8'))
const entries = Object.entries(pluginMap).sort(([left], [right]) => left.localeCompare(right))

for (const [_runtimeId, workspace] of entries) {
  const manifest = path.join(root, 'plugins', workspace, 'package.json')
  if (!fs.existsSync(manifest)) throw new Error(`missing plugin workspace: plugins/${workspace}`)
  const packageName = JSON.parse(fs.readFileSync(manifest, 'utf8')).name
  if (packageName !== `@tarakamail/plugin-${workspace}`) {
    throw new Error(`unexpected package name in plugins/${workspace}: ${packageName}`)
  }
}

const registry = [
  'export const builtinPlugins = {',
  ...entries.map(
    ([runtimeId, workspace]) =>
      `  ${JSON.stringify(runtimeId)}: () => import('@tarakamail/plugin-${workspace}'),`,
  ),
  '}',
  '',
  'export default builtinPlugins',
  '',
].join('\n')
const registryPath = path.join(root, 'packages/tarakamail/src/registry.ts')

const appManifestPath = path.join(root, 'packages/tarakamail/package.json')
const appManifest = JSON.parse(fs.readFileSync(appManifestPath, 'utf8'))
const nonPluginDependencies = Object.fromEntries(
  Object.entries(appManifest.dependencies).filter(([name]) => !name.startsWith('@tarakamail/plugin-')),
)
appManifest.dependencies = {
  ...nonPluginDependencies,
  ...Object.fromEntries(entries.map(([_runtimeId, workspace]) => [`@tarakamail/plugin-${workspace}`, 'workspace:^'])),
}
const serializedManifest = `${JSON.stringify(appManifest, null, 2)}\n`

if (checkOnly) {
  if (fs.readFileSync(registryPath, 'utf8') !== registry) {
    throw new Error('plugin registry is out of date; run node tools/sync-plugin-registry.mjs')
  }
  if (fs.readFileSync(appManifestPath, 'utf8') !== serializedManifest) {
    throw new Error('application plugin dependencies are out of date; run node tools/sync-plugin-registry.mjs')
  }
} else {
  fs.writeFileSync(registryPath, registry)
  fs.writeFileSync(appManifestPath, serializedManifest)
}

console.log(`${checkOnly ? 'Validated' : 'Synchronized'} ${entries.length} plugin registry entries`)
