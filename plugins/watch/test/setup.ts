import fixtures from '@tarakamail/test-fixtures'
import * as currentPlugin from '../src/index'
import * as redisPlugin from '@tarakamail/plugin-redis'

for (const name of ["watch","watch","watch","index","../index","../src/index"]) {
  fixtures.setPluginModule(name, currentPlugin)
}

fixtures.setPluginModule('@tarakamail/plugin-redis', redisPlugin)
