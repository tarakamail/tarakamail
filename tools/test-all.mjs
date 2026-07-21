import { availableParallelism } from 'node:os'
import { readdir, readFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import process from 'node:process'

const workspaceRoot = process.cwd()

function workerCount(value) {
  const cores = availableParallelism()
  if (!value) return Math.max(1, Math.floor(cores / 2))
  if (value.endsWith('%')) return Math.max(1, Math.floor((cores * Number(value.slice(0, -1))) / 100))
  return Math.max(1, Number.parseInt(value, 10) || 1)
}

async function testPackages() {
  const roots = await Promise.all(
    ['packages', 'plugins'].map(async (group) => {
      const groupRoot = join(workspaceRoot, group)
      const entries = await readdir(groupRoot, { withFileTypes: true })
      return Promise.all(
        entries
          .filter((entry) => entry.isDirectory())
          .map(async (entry) => {
            const root = join(groupRoot, entry.name)
            try {
              const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
              return pkg.scripts?.test ? root : null
            } catch {
              return null
            }
          }),
      )
    }),
  )
  return roots.flat(2).filter(Boolean).sort()
}

const packages = await testPackages()
const limit = workerCount(process.env.TEST_CONCURRENCY ?? '50%')
let next = 0
let failed = false

async function runPackage(root) {
  const relativeRoot = root.slice(workspaceRoot.length + 1)
  await new Promise((resolve) => {
    const child = spawn('pnpm', ['--dir', root, 'test'], {
      // The scheduler owns all parallelism; a package's Vitest process stays
      // single-worker so TEST_CONCURRENCY is a real global cap.
      env: { ...process.env, VITEST_MAX_WORKERS: '1' },
      stdio: 'inherit',
    })
    child.on('error', (error) => {
      console.error(`${relativeRoot}: ${error.message}`)
      failed = true
      resolve()
    })
    child.on('exit', (code, signal) => {
      if (code !== 0) {
        console.error(`${relativeRoot}: test process ${signal ? `ended with ${signal}` : `exited with ${code}`}`)
        failed = true
      }
      resolve()
    })
  })
}

await Promise.all(
  Array.from({ length: Math.min(limit, packages.length) }, async () => {
    while (next < packages.length) await runPackage(packages[next++])
  }),
)

process.exitCode = failed ? 1 : 0
