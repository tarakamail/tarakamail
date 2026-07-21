import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(process.argv[2] ?? 'dist')

function walk(dir) {
  if (!fs.existsSync(dir)) return []
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const target = path.join(dir, entry.name)
    return entry.isDirectory() ? walk(target) : [target]
  })
}

function emittedTarget(file, specifier) {
  if (!specifier.startsWith('.') || path.extname(specifier)) return specifier
  const target = path.resolve(path.dirname(file), specifier)
  if (fs.existsSync(`${target}.d.ts`)) return `${specifier}.js`
  if (fs.existsSync(path.join(target, 'index.d.ts'))) return `${specifier}/index.js`
  return `${specifier}.js`
}

for (const file of walk(root).filter((name) => name.endsWith('.d.ts'))) {
  const source = fs.readFileSync(file, 'utf8')
  const rewritten = source.replace(
    /(\bfrom\s+|\bimport\s*\(|\bexport\s+[^'\";]*?\s+from\s+)(['\"])(\.[^'\"]+)\2/g,
    (match, prefix, quote, specifier) => `${prefix}${quote}${emittedTarget(file, specifier)}${quote}`,
  )
  fs.writeFileSync(file, rewritten)
}
