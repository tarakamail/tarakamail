import fixtures from '@tarakamail/test-fixtures'
import * as currentPlugin from '../src/index'
import * as redisPlugin from '../../redis/src/index'

for (const name of ["recipient-routes","recipient-routes","recipient-routes","index","../index","../src/index"]) {
  fixtures.setPluginModule(name, currentPlugin)
}

fixtures.setPluginModule('@tarakamail/plugin-redis', redisPlugin)
