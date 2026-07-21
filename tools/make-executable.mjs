import fs from 'node:fs'
import path from 'node:path'

for (const target of process.argv.slice(2)) {
  const file = path.resolve(target)
  if (!fs.existsSync(file)) throw new Error(`missing executable: ${file}`)
  fs.chmodSync(file, 0o755)
}
