import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const workspaceRoot = dirname(fileURLToPath(import.meta.url))
const fixtureSetupFile = join(workspaceRoot, 'tools', 'vitest-project-setup.ts')

function workspaceSourceAliases() {
  const aliases = []
  for (const group of ['packages', 'plugins']) {
    const groupRoot = join(workspaceRoot, group)
    for (const entry of readdirSync(groupRoot, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const root = join(groupRoot, entry.name)
      const manifestPath = join(root, 'package.json')
      if (!existsSync(manifestPath)) continue
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
      for (const [exportPath, conditions] of Object.entries(manifest.exports ?? {})) {
        const sourceExport = conditions?.['@tarakamail/source']
        if (typeof sourceExport !== 'string') continue
        if (exportPath.includes('*') && sourceExport.includes('*')) {
          const requestPrefix = `${manifest.name}/${exportPath.slice(2, exportPath.indexOf('*'))}`
          const escapedPrefix = requestPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
          aliases.push({
            find: new RegExp(`^${escapedPrefix}(.+)$`),
            replacement: join(root, sourceExport).replace('*', '$1'),
          })
          continue
        }
        if (sourceExport.includes('*')) continue
        const request = exportPath === '.' ? manifest.name : `${manifest.name}/${exportPath.slice(2)}`
        const escapedRequest = request.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        aliases.push({
          find: new RegExp(`^${escapedRequest}$`),
          replacement: join(root, sourceExport),
        })
      }
    }
  }
  return aliases
}

const sourceAliases = workspaceSourceAliases()

function workspaceProjects() {
  const projects = []

  for (const group of ['packages', 'plugins']) {
    const groupRoot = join(workspaceRoot, group)
    for (const entry of readdirSync(groupRoot, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const root = join(groupRoot, entry.name)
      const manifestPath = join(root, 'package.json')
      if (!existsSync(manifestPath)) continue

      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
      if (!manifest.scripts?.test) continue

      const setupFile = join(root, 'test', 'setup.ts')
      const globalSetupFile = join(root, 'test', 'global-setup.ts')
      const usesTestFixtures = Boolean(
        manifest.dependencies?.['@tarakamail/test-fixtures'] ??
          manifest.devDependencies?.['@tarakamail/test-fixtures'],
      )
      projects.push({
        extends: true,
        root,
        resolve: {
          alias: sourceAliases,
          conditions: ['@tarakamail/source'],
        },
        test: {
          provide: {
            tarakamailProjectRoot: root,
          },
          name: manifest.name,
          include: ['test/**/*.ts'],
          exclude: [
            'test/fixtures/**',
            'test/installation/**',
            'test/setup.ts',
            'test/global-setup.ts',
            'test/_setup.ts',
            'test/helpers.ts',
            'test/ldap-endpoints.ts',
            'test/ldap-available.ts',
          ],
          setupFiles: [
            ...(usesTestFixtures ? [fixtureSetupFile] : []),
            ...(existsSync(setupFile) ? [setupFile] : []),
          ],
          globalSetup: existsSync(globalSetupFile) ? [globalSetupFile] : [],
          isolate: true,
          fileParallelism: true,
        },
      })
    }
  }

  return projects
}

export default defineConfig({
  resolve: {
    alias: sourceAliases,
    conditions: ['@tarakamail/source'],
  },
  test: {
    execArgv: ['--conditions=@tarakamail/source', '--import', 'tsx'],
    globals: true,
    maxWorkers: '50%',
    projects: workspaceProjects(),
  },
})
