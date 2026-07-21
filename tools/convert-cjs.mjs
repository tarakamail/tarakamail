import fs from 'node:fs'
import path from 'node:path'

const packageMap = new Map([
  ['@haraka/email-address', '@tarakamail/email-address'],
  ['haraka-config', '@tarakamail/config'],
  ['haraka-constants', '@tarakamail/constants'],
  ['haraka-dsn', '@tarakamail/dsn'],
  ['haraka-email-message', '@tarakamail/email-message'],
  ['haraka-message-stream', '@tarakamail/message-stream'],
  ['haraka-net-utils', '@tarakamail/net-utils'],
  ['haraka-notes', '@tarakamail/notes'],
  ['haraka-plugin-redis', '@tarakamail/plugin-redis'],
  ['haraka-results', '@tarakamail/results'],
  ['haraka-tld', '@tarakamail/tld'],
  ['haraka-test-fixtures', '@tarakamail/test-fixtures'],
  ['haraka-utils', '@tarakamail/utils'],
])

function walk(target) {
  if (!fs.existsSync(target)) return []
  const stat = fs.statSync(target)
  if (stat.isFile()) return [target]
  return fs.readdirSync(target, { withFileTypes: true }).flatMap((entry) =>
    walk(path.join(target, entry.name)),
  )
}

function localTargetExists(file, specifier) {
  const target = path.resolve(path.dirname(file), specifier)
  return fs.existsSync(`${target}.ts`) || fs.existsSync(path.join(target, 'index.ts'))
}

function mappedSpecifier(specifier) {
  return packageMap.get(specifier) ?? specifier
}

function relocateTestSpecifier(file, specifier) {
  if (!specifier.startsWith('.') || !file.includes(`${path.sep}test${path.sep}`)) return specifier
  const marker = `${path.sep}test${path.sep}`
  const root = file.slice(0, file.indexOf(marker))
  const originalTarget = path.resolve(path.dirname(file), specifier)
  if (fs.existsSync(`${originalTarget}.ts`) || fs.existsSync(path.join(originalTarget, 'index.ts'))) return specifier
  const relativeToRoot = path.relative(root, originalTarget)
  if (relativeToRoot.startsWith('..')) return specifier
  const movedTarget = path.join(root, 'src', relativeToRoot)
  if (!fs.existsSync(`${movedTarget}.ts`) && !fs.existsSync(path.join(movedTarget, 'index.ts'))) return specifier
  const relocated = path.relative(path.dirname(file), movedTarget).split(path.sep).join('/')
  return relocated.startsWith('.') ? relocated : `./${relocated}`
}

function exportedNames(source, file) {
  const names = new Set()
  for (const match of source.matchAll(/(?:^|[^\w.])(?:exports|module\.exports)\.([A-Za-z_$][\w$]*)/gm)) {
    names.add(match[1])
  }
  for (const match of source.matchAll(/module\.exports\s*=\s*\{([\s\S]*?)\n?\}/g)) {
    for (const property of match[1].matchAll(/(?:^|,)\s*([A-Za-z_$][\w$]*)\s*(?=:|,|$)/gm)) names.add(property[1])
  }
  if (file.endsWith('/packages/net-utils/src/index.ts')) {
    names.add('get_mx')
    names.add('get_implicit_mx')
    names.add('resolve_mx_hosts')
  }
  return [...names].sort()
}

function convert(file) {
  if (!file.endsWith('.ts')) return
  let source = fs.readFileSync(file, 'utf8')
  const shebang = source.startsWith('#!') ? source.slice(0, source.indexOf('\n')) : ''
  if (shebang) source = source.slice(source.indexOf('\n') + 1)

  for (const [before, after] of packageMap) source = source.replaceAll(before, after)
  source = source.replace(/((?:from\s+|import\s*\()(['\"])(\.[^'\"]+))\.(?:[cm]?js|tsx?)(\2)/g, '$1$4')

  if (file.includes(`${path.sep}test${path.sep}`)) {
    source = source
      .replace(/require\((['\"])\.\.\/?\1\)/g, "require('../src/index')")
      .replace(/require\((['\"])\.\.\/(?:index|config)\1\)/g, "require('../src/index')")
      .replace(/require\((['\"])\.\.\/lib\//g, "require($1../src/lib/")
  }

  source = source.replace(/require\(\s*(['\"])(\.[^'\"]+)\1\s*\)/g, (_match, quote, specifier) => {
    return `require(${quote}${relocateTestSpecifier(file, specifier)}${quote})`
  })

  const isEsm = /^\s*(?:import|export)\s/m.test(source)
  if (isEsm) {
    fs.writeFileSync(file, `${shebang ? `${shebang}\n` : ''}${source}`)
    return
  }

  const staticSpecifiers = new Set()
  for (const match of source.matchAll(/require\(\s*(['\"])([^'\"]+)\1\s*\)/g)) {
    const specifier = mappedSpecifier(match[2])
    if (specifier.startsWith('.') ? localTargetExists(file, specifier) : specifier.startsWith('@tarakamail/')) {
      staticSpecifiers.add(specifier)
    }
  }

  const imports = [...staticSpecifiers].sort().map(
    (specifier, index) => `import * as __cjsImport${index} from '${specifier}'`,
  )
  const cases = [...staticSpecifiers].sort().map(
    (specifier, index) => `    case '${specifier}': return __cjsImport${index}.default ?? __cjsImport${index}`,
  )
  const names = exportedNames(source, file)
  const named = names.flatMap((name, index) => [
    `const __cjsNamed${index} = __cjsDefault.${name}`,
    `export { __cjsNamed${index} as ${name} }`,
  ])

  const prelude = [
    "import { createRequire as __createRequire } from 'node:module'",
    "import { fileURLToPath as __fileURLToPath } from 'node:url'",
    "import { dirname as __pathDirname } from 'node:path'",
    ...imports,
    '',
    'const __nativeRequire = __createRequire(import.meta.url)',
    'const require = (specifier) => {',
    '  switch (specifier) {',
    ...cases,
    '    default: {',
    '      const loaded = __nativeRequire(specifier)',
    '      return loaded?.default ?? loaded',
    '    }',
    '  }',
    '}',
    'require.resolve = __nativeRequire.resolve',
    'require.cache = __nativeRequire.cache',
    'require.main = __nativeRequire.main',
    'require.extensions = __nativeRequire.extensions',
    'const module = { exports: {} }',
    'const exports = module.exports',
    'const __filename = __fileURLToPath(import.meta.url)',
    'const __dirname = __pathDirname(__filename)',
    '',
  ].join('\n')

  const epilogue = [
    '',
    'const __cjsDefault = module.exports',
    'export default __cjsDefault',
    ...named,
    '',
  ].join('\n')

  fs.writeFileSync(file, `${shebang ? `${shebang}\n` : ''}${prelude}${source.trimStart()}\n${epilogue}`)
}

for (const target of process.argv.slice(2)) {
  for (const file of walk(path.resolve(target))) convert(file)
}
