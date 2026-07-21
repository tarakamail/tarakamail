import fs from 'node:fs'
import path from 'node:path'

for (const target of process.argv.slice(2)) {
  const resolved = path.resolve(target)
  if (resolved === process.cwd() || resolved === path.parse(resolved).root) {
    throw new Error(`refusing to clean broad path: ${resolved}`)
  }
  fs.rmSync(resolved, { recursive: true, force: true })
}
