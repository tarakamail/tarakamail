import fs from 'node:fs'
import path from 'node:path'

const root = process.cwd()
const errors = []

function walk(dir) {
  if (!fs.existsSync(dir)) return []
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (['node_modules', '.git'].includes(entry.name)) return []
    const target = path.join(dir, entry.name)
    return entry.isDirectory() ? walk(target) : [target]
  })
}

for (const file of walk(root)) {
  if (!fs.existsSync(file)) continue
  const relative = path.relative(root, file)
  // Framework-generated files (e.g. TanStack Router's routeTree.gen.ts) emit
  // relative imports with extensions; they are regenerated, not authored.
  if (path.basename(file) === 'routeTree.gen.ts') continue
  const source = fs.readFileSync(file, 'utf8')
  const specifiers = [...source.matchAll(/(?:from\s+|import\s*\(|require\s*\()(['\"])(\.[^'\"]+)\1/g)].map(
    (match) => match[2],
  )
  if (file.endsWith('.ts') && !relative.includes(`${path.sep}dist${path.sep}`)) {
    const mechanicalCjsPatterns = [
      /\bconst module\s*=\s*\{\s*exports:\s*\{\}\s*\}/,
      /\bconst exports\s*=\s*module\.exports/,
      /\b__cjs(?:Import|Default|Named)\w*/,
      /require\.(?:resolve|cache|main|extensions)\s*=\s*__nativeRequire/,
    ]
    if (mechanicalCjsPatterns.some((pattern) => pattern.test(source))) {
      errors.push(`${relative}: mechanical CommonJS compatibility shim is not allowed`)
    }
    for (const specifier of specifiers) {
      if (/\.(?:[cm]?js|tsx?)$/.test(specifier)) errors.push(`${relative}: source import must be extensionless: ${specifier}`)
    }
  }
  if ((file.endsWith('.js') || file.endsWith('.d.ts')) && relative.includes(`${path.sep}dist${path.sep}`)) {
    for (const specifier of specifiers) {
      if (!path.extname(specifier)) errors.push(`${relative}: emitted import needs an extension: ${specifier}`)
    }
  }
}

if (errors.length) {
  console.error(errors.join('\n'))
  process.exitCode = 1
}
