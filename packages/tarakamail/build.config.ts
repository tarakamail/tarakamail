import { defineBuildConfig } from 'unbuild'

export default defineBuildConfig({
  entries: ['src/index', 'src/cli', 'src/registry'],
  clean: true,
  declaration: false,
  sourcemap: true,
  failOnWarn: false,
  rollup: {
    emitCJS: false,
    output: {
      preserveModules: true,
      preserveModulesRoot: 'src',
      entryFileNames: '[name].js',
      chunkFileNames: '[name].js',
    },
  },
})
