import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'

const snapshotRoot = process.argv[2]
if (!snapshotRoot) throw new Error('usage: node tools/import-haraka-plugins.mjs <snapshot-root>')

const repositoryRoot = path.resolve(import.meta.dirname, '..')

const plugins = [
  ['haraka-plugin-access', 'access'],
  ['haraka-plugin-aliases', 'aliases'],
  ['haraka-plugin-asn', 'asn'],
  ['haraka-plugin-attachment', 'attachment'],
  ['haraka-plugin-auth-imap', 'auth-imap'],
  ['haraka-plugin-auth-ldap', 'auth-ldap'],
  ['haraka-plugin-avg', 'avg'],
  ['haraka-plugin-bounce', 'bounce'],
  ['haraka-plugin-clamd', 'clamd'],
  ['haraka-plugin-dcc', 'dcc'],
  ['haraka-plugin-dkim', 'dkim'],
  ['haraka-plugin-dmarc-perl', 'dmarc-perl'],
  ['haraka-plugin-dns-list', 'dns-list'],
  ['haraka-plugin-dovecot', 'dovecot'],
  ['haraka-plugin-early_talker', 'early_talker'],
  ['haraka-plugin-elasticsearch', 'elasticsearch'],
  ['haraka-plugin-esets', 'esets'],
  ['haraka-plugin-fcrdns', 'fcrdns'],
  ['haraka-plugin-geoip', 'geoip'],
  ['haraka-plugin-graph', 'graph'],
  ['haraka-plugin-greylist', 'greylist'],
  ['haraka-plugin-headers', 'headers'],
  ['haraka-plugin-helo.checks', 'helo.checks'],
  ['haraka-plugin-karma', 'karma'],
  ['haraka-plugin-known-senders', 'known-senders'],
  ['haraka-plugin-ldap', 'ldap'],
  ['haraka-plugin-limit', 'limit'],
  ['haraka-plugin-log-reader', 'log-reader'],
  ['haraka-plugin-mail_from.is_resolvable', 'mail_from.is_resolvable'],
  ['haraka-plugin-mailauth', 'mailauth'],
  ['haraka-plugin-messagesniffer', 'messagesniffer'],
  ['haraka-plugin-milter', 'milter'],
  ['haraka-plugin-outbound-rate-limit', 'outbound-rate-limit'],
  ['haraka-plugin-p0f', 'p0f'],
  ['haraka-plugin-qmail-deliverable', 'qmail-deliverable'],
  ['haraka-plugin-queue-rabbitmq', 'queue-rabbitmq'],
  ['haraka-plugin-rcpt_to-strip-tagging', 'rcpt_to-strip-tagging'],
  ['haraka-plugin-rcpt-ldap', 'rcpt-ldap'],
  ['haraka-plugin-rcpt-postgresql', 'rcpt-postgresql'],
  ['haraka-plugin-recipient-routes', 'recipient-routes'],
  ['haraka-plugin-relay', 'relay'],
  ['haraka-plugin-rspamd', 'rspamd'],
  ['haraka-plugin-spamassassin', 'spamassassin'],
  ['haraka-plugin-spf', 'spf'],
  ['haraka-plugin-syslog', 'syslog'],
  ['haraka-plugin-uribl', 'uribl'],
  ['haraka-plugin-vmta', 'vmta'],
  ['haraka-plugin-watch', 'watch'],
  ['haraka-plugin-wildduck', 'wildduck'],
]

const dependencyNames = new Map([
  ['@haraka/email-address', '@tarakamail/core/address'],
  ['haraka-config', '@tarakamail/config'],
  ['haraka-constants', '@tarakamail/core/constants'],
  ['haraka-dsn', '@tarakamail/core/dsn'],
  ['haraka-email-message', '@tarakamail/core/message'],
  ['haraka-message-stream', '@tarakamail/core/stream'],
  ['haraka-net-utils', '@tarakamail/core/net'],
  ['haraka-notes', '@tarakamail/core/notes'],
  ['haraka-results', '@tarakamail/core/results'],
  ['haraka-tld', '@tarakamail/core/tld'],
  ['haraka-utils', '@tarakamail/core/utils'],
  ['haraka-test-fixtures', '@tarakamail/test-fixtures'],
  ['haraka-plugin-redis', '@tarakamail/plugin-redis'],
  ['haraka-plugin-spf', '@tarakamail/plugin-spf'],
])

const mochaRepositories = new Set([
  'haraka-plugin-auth-imap',
  'haraka-plugin-auth-ldap',
  'haraka-plugin-dmarc-perl',
  'haraka-plugin-milter',
  'haraka-plugin-rcpt_to-strip-tagging',
  'haraka-plugin-rcpt-ldap',
  'haraka-plugin-rcpt-postgresql',
  'haraka-plugin-vmta',
])

function workspaceName(runtimeId) {
  return runtimeId.replace(/[._/]+/g, '-').replace(/-+/g, '-')
}

function mapSpecifier(specifier) {
  const withoutJs = specifier.startsWith('.') ? specifier.replace(/\.js$/, '') : specifier
  return dependencyNames.get(withoutJs) ?? withoutJs
}

function convertRequires(source) {
  const imports = []
  let code = source

  code = code.replace(
    /^(\s*)(?:const|let|var)\s+(\{[^\n]+\})\s*=\s*require\((['"])([^'"]+)\3\)\s*;?\s*$/gm,
    (_match, indent, binding, _quote, specifier) => {
      imports.push(`${indent}import ${binding.replace(/:\s*/g, ' as ')} from '${mapSpecifier(specifier)}'`)
      return ''
    },
  )
  code = code.replace(
    /^(\s*)(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*require\((['"])([^'"]+)\3\)\.([A-Za-z_$][\w$]*)\s*;?\s*$/gm,
    (_match, indent, binding, _quote, specifier, property) => {
      imports.push(`${indent}import { ${property} as ${binding} } from '${mapSpecifier(specifier)}'`)
      return ''
    },
  )
  code = code.replace(
    /^(\s*)(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*require\((['"])([^'"]+)\3\)\s*;?\s*$/gm,
    (_match, indent, binding, _quote, specifier) => {
      imports.push(`${indent}import ${binding} from '${mapSpecifier(specifier)}'`)
      return ''
    },
  )
  code = code.replace(
    /^(\s*)require\((['"])([^'"]+)\2\)\s*;?\s*$/gm,
    (_match, indent, _quote, specifier) => {
      imports.push(`${indent}import '${mapSpecifier(specifier)}'`)
      return ''
    },
  )

  if (imports.length) code = `${imports.join('\n')}\n${code}`
  return code
}

function convertExports(source, usePluginDefault) {
  const exportNames = new Set([...source.matchAll(/\bexports\.([A-Za-z_$][\w$]*)/g)].map((match) => match[1]))
  let code = source

  code = code.replace(
    /exports\.([A-Za-z_$][\w$]*)\s*=\s*exports\.([A-Za-z_$][\w$]*)\s*=\s*(async\s+)?function\s*\(/g,
    (_match, first, second, asyncKeyword = '') => {
      exportNames.add(first)
      exportNames.add(second)
      return `${asyncKeyword}function ${first}(`
    },
  )
  if (exportNames.has('hook_init_master') && exportNames.has('hook_init_child')) {
    code += '\nconst hook_init_child = hook_init_master\n'
  }

  code = code.replace(
    /(?:module\.)?exports\.([A-Za-z_$][\w$]*)\s*=\s*(async\s+)?function\s*\(/g,
    (_match, name, asyncKeyword = '') => `${asyncKeyword}function ${name}(`,
  )
  code = code.replace(
    /(?:module\.)?exports\.([A-Za-z_$][\w$]*)\s*=\s*/g,
    (_match, name) => {
      exportNames.add(name)
      return `let ${name} = `
    },
  )
  code = code.replace(/\bexports\.([A-Za-z_$][\w$]*)/g, '$1')

  code = code.replace(/module\.exports\s*=\s*\{([^{}]+)\}\s*;?/g, (_match, members) => {
    const names = members
      .split(',')
      .map((member) => member.trim())
      .filter(Boolean)
      .map((member) => member.split(':')[0].trim())
    const exports = names.length ? `\nexport { ${names.join(', ')} }` : ''
    return `const moduleApi = {${members}}\nexport default moduleApi${exports}`
  })
  code = code.replace(/module\.exports\s*=\s*([A-Za-z_$][\w$]*)\s*;?/g, 'export default $1')

  if (exportNames.size) {
    const names = [...exportNames].sort()
    code += `\nexport { ${names.join(', ')} }\n`
    if (usePluginDefault) code += `\nconst plugin = { ${names.join(', ')} }\nexport default plugin\n`
  }
  return code
}

function transformJavaScript(source, { main = false, test = false } = {}) {
  let code = source
    .replace(/^#!.*\n/, '')
    .replace(/^\s*['"]use strict['"];?\s*$/gm, '')
    .replace(/\r\n/g, '\n')

  if (test) {
    code = code
      .replace(/(['"])\.\.\/index(?:\.js)?\1/g, "$1../src/index$1")
      .replace(/(['"])\.\.\/plugins(?:\.js)?\1/g, "$1../src/plugins$1")
      .replace(/(['"])\.\.\/lib\//g, "$1../src/lib/")
  }
  code = convertRequires(code)
  code = convertExports(code, main)
  code = code.replace(/(['"])(haraka-(?:config|constants|dsn|email-message|message-stream|net-utils|notes|results|tld|utils|test-fixtures|plugin-redis|plugin-spf)|@haraka\/email-address)\1/g, (_match, quote, specifier) => `${quote}${mapSpecifier(specifier)}${quote}`)

  if (code.includes('__dirname')) {
    code = `import { fileURLToPath } from 'node:url'\n${code}`
    code = code.replace(/\b__dirname\b/g, 'moduleDir')
    code = `const moduleDir = fileURLToPath(new URL('.', import.meta.url))\n${code}`
  }
  if (/\brequire\s*\(/.test(code)) {
    code = `import { createRequire } from 'node:module'\nconst require = createRequire(import.meta.url)\n${code}`
  }
  return `${code.trim()}\n`
}

function copyJavaScriptTree(sourceDir, targetDir, options = {}) {
  if (!fs.existsSync(sourceDir)) return
  for (const entry of fs.readdirSync(sourceDir, { withFileTypes: true })) {
    const source = path.join(sourceDir, entry.name)
    const target = path.join(targetDir, entry.name.replace(/\.js$/, '.ts'))
    if (entry.isDirectory()) {
      copyJavaScriptTree(source, target, options)
    } else if (entry.name.endsWith('.js')) {
      fs.mkdirSync(path.dirname(target), { recursive: true })
      fs.writeFileSync(target, transformJavaScript(fs.readFileSync(source, 'utf8'), options))
    } else {
      fs.mkdirSync(path.dirname(target), { recursive: true })
      fs.copyFileSync(source, target)
    }
  }
}

function mapDependencies(dependencies = {}) {
  return Object.fromEntries(
    Object.entries(dependencies).map(([name, version]) => {
      const mapped = dependencyNames.get(name) ?? name
      return [mapped, mapped.startsWith('@tarakamail/') ? 'workspace:^' : version]
    }),
  )
}

function writeJson(file, value) {
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`)
}

for (const [repository, runtimeId] of plugins) {
  const sourceRoot = path.join(snapshotRoot, repository)
  const upstreamManifest = JSON.parse(fs.readFileSync(path.join(sourceRoot, 'package.json'), 'utf8'))
  const shortName = workspaceName(runtimeId)
  const targetRoot = path.join(repositoryRoot, 'plugins', shortName)
  if (fs.existsSync(targetRoot)) throw new Error(`destination already exists: ${targetRoot}`)
  fs.mkdirSync(path.join(targetRoot, 'src'), { recursive: true })

  const indexSource = fs.readFileSync(path.join(sourceRoot, 'index.js'), 'utf8')
  fs.writeFileSync(path.join(targetRoot, 'src', 'index.ts'), transformJavaScript(indexSource, { main: true }))
  copyJavaScriptTree(path.join(sourceRoot, 'lib'), path.join(targetRoot, 'src', 'lib'))
  if (fs.existsSync(path.join(sourceRoot, 'plugins.js'))) {
    fs.writeFileSync(
      path.join(targetRoot, 'src', 'plugins.ts'),
      transformJavaScript(fs.readFileSync(path.join(sourceRoot, 'plugins.js'), 'utf8')),
    )
  }

  const assetDirectories = ['config', 'templates', 'html', 'contrib']
  for (const directory of assetDirectories) {
    const source = path.join(sourceRoot, directory)
    if (fs.existsSync(source)) fs.cpSync(source, path.join(targetRoot, directory), { recursive: true })
  }
  const standaloneConfig = path.join(sourceRoot, 'outbound_rate_limit.ini')
  if (fs.existsSync(standaloneConfig)) {
    fs.mkdirSync(path.join(targetRoot, 'config'), { recursive: true })
    fs.copyFileSync(standaloneConfig, path.join(targetRoot, 'config', 'outbound_rate_limit.ini'))
  }
  if (repository === 'haraka-plugin-wildduck') {
    fs.copyFileSync(path.join(sourceRoot, 'LICENSE'), path.join(targetRoot, 'LICENSE'))
  }

  const upstreamTest = path.join(sourceRoot, 'test')
  if (fs.existsSync(upstreamTest)) copyJavaScriptTree(upstreamTest, path.join(targetRoot, 'test'), { test: true })
  else fs.mkdirSync(path.join(targetRoot, 'test'), { recursive: true })

  const setup = `import fixtures from '@tarakamail/test-fixtures'\nimport * as currentPlugin from '../src/index'\n\nfor (const name of ${JSON.stringify([runtimeId, shortName, repository.slice(14), 'index', '../index', '../src/index'])}) {\n  fixtures.setPluginModule(name, currentPlugin)\n}\n`
  fs.writeFileSync(path.join(targetRoot, 'test', 'setup.ts'), setup)

  const testFiles = fs.readdirSync(path.join(targetRoot, 'test')).filter((name) => name.endsWith('.ts') && name !== 'setup.ts')
  if (!testFiles.length) {
    fs.writeFileSync(
      path.join(targetRoot, 'test', 'smoke.ts'),
      `import assert from 'node:assert/strict'\nimport { test } from 'node:test'\nimport plugin from '../src/index'\n\ntest('${runtimeId} exports a plugin', () => {\n  assert.equal(typeof plugin, 'object')\n})\n`,
    )
  }
  const nodeTestEntries = fs
    .readdirSync(path.join(targetRoot, 'test'), { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.ts'))
    .map((entry) => entry.name)
    .filter((name) => name !== 'setup.ts')
    .sort()

  const files = ['dist', 'src', 'README.md']
  for (const directory of assetDirectories) if (fs.existsSync(path.join(targetRoot, directory))) files.push(directory)
  if (repository === 'haraka-plugin-wildduck') files.push('LICENSE')
  const dependencies = mapDependencies(upstreamManifest.dependencies)
  const devDependencies = { '@tarakamail/test-fixtures': 'workspace:^' }
  if (mochaRepositories.has(repository)) devDependencies.mocha = '^11.7.4'

  const testCommand = mochaRepositories.has(repository)
    ? 'mocha --import=tsx --require ./test/setup.ts "test/**/*.ts"'
    : `node --import tsx --import ./test/setup.ts --conditions=@tarakamail/source --test --test-force-exit --test-concurrency=1 ${nodeTestEntries.map((name) => `test/${name}`).join(' ')}`

  const manifest = {
    name: `@tarakamail/plugin-${shortName}`,
    version: upstreamManifest.version,
    type: 'module',
    description: upstreamManifest.description ?? `TarakaMail ${runtimeId} plugin`,
    license: repository === 'haraka-plugin-graph' ? 'UNLICENSED' : upstreamManifest.license,
    engines: { node: '>=22' },
    files,
    exports: {
      '.': {
        '@tarakamail/source': './src/index.ts',
        types: './dist/index.d.ts',
        import: './dist/index.js',
        default: './dist/index.js',
      },
      './package.json': './package.json',
    },
    scripts: {
      build: 'unbuild && tsc -p tsconfig.build.json && node ../../tools/rewrite-declarations.mjs dist',
      clean: 'node ../../tools/clean.mjs dist',
      typecheck: 'tsc --noEmit -p tsconfig.json',
      test: testCommand,
    },
    ...(Object.keys(dependencies).length ? { dependencies } : {}),
    devDependencies,
  }
  writeJson(path.join(targetRoot, 'package.json'), manifest)

  writeJson(path.join(targetRoot, 'tsconfig.json'), {
    extends: '../../tsconfig.base.json',
    compilerOptions: { rootDir: '.' },
    include: ['src/**/*.ts', 'test/**/*.ts'],
  })
  writeJson(path.join(targetRoot, 'tsconfig.build.json'), {
    extends: '../../tsconfig.base.json',
    compilerOptions: {
      rootDir: 'src',
      outDir: 'dist',
      declaration: true,
      declarationMap: true,
      emitDeclarationOnly: true,
    },
    include: ['src/**/*.ts'],
  })
  fs.writeFileSync(path.join(targetRoot, 'build.config.ts'), 'export { default } from "../../build.config"\n')

  const licenseText = repository === 'haraka-plugin-wildduck'
    ? 'This package is licensed under EUPL-1.1+. See [LICENSE](./LICENSE).'
    : repository === 'haraka-plugin-graph'
      ? 'The captured upstream snapshot did not declare a license; do not publish this package until its license is clarified.'
      : 'Licensed under the repository-level [MIT License](../../LICENSE).'
  fs.writeFileSync(
    path.join(targetRoot, 'README.md'),
    `# @tarakamail/plugin-${shortName}\n\n${upstreamManifest.description ?? `TarakaMail ${runtimeId} plugin.`}\n\nRuntime plugin ID: \`${runtimeId}\`.\n\n## Usage\n\n\`\`\`ts\nimport plugin from '@tarakamail/plugin-${shortName}'\n\`\`\`\n\nTarakaMail loads this package through its built-in plugin registry. Runtime configuration defaults are in \`config/\` when supplied upstream.\n\n## Development\n\n\`\`\`sh\npnpm --filter @tarakamail/plugin-${shortName} typecheck\npnpm --filter @tarakamail/plugin-${shortName} test\npnpm --filter @tarakamail/plugin-${shortName} build\n\`\`\`\n\n## License\n\n${licenseText}\n`,
  )
}

console.log(`Imported ${plugins.length} Haraka plugins from ${snapshotRoot}`)
