import { defineBuildConfig } from 'unbuild'

export default defineBuildConfig({
  entries: ['src/index', 'src/smtp-client'],
  clean: true,
  declaration: false,
  sourcemap: true,
  failOnWarn: false,
  rollup: { emitCJS: false, output: { preserveModules: true, preserveModulesRoot: 'src' } },
})
