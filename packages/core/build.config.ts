import { defineBuildConfig } from 'unbuild'

export default defineBuildConfig({
  entries: [
    'src/index',
    'src/outbound/index',
    'src/address/index',
    'src/constants/index',
    'src/dsn/index',
    'src/message/index',
    'src/net/index',
    'src/state/notes',
    'src/state/results',
    'src/stream/index',
    'src/tld/index',
    'src/utils/index',
    'src/logger',
    'src/plugins',
    'src/transaction',
    'src/tls-socket',
    'src/runtime',
    'src/server',
    'src/connection',
  ],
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
