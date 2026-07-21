import { defineConfig } from 'vitest/config'
import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const workspaceRoot = dirname(fileURLToPath(import.meta.url))
const currentRoot = resolve(process.cwd())
const setupFile = resolve(currentRoot, 'test/setup.ts')

export default defineConfig({
  resolve: {
    conditions: ['@tarakamail/source'],
  },
  test: {
    execArgv: ['--import', 'tsx'],
    globals: true,
    include: ['test/**/*.ts'],
    exclude: ['test/fixtures/**', 'test/installation/**', 'test/setup.ts'],
    setupFiles: existsSync(setupFile) ? [setupFile] : [],
    // Core has legacy module singletons and a shared on-disk queue.
    fileParallelism: currentRoot !== resolve(workspaceRoot, 'packages/core'),
  },
})
