import fixtures from '@tarakamail/test-fixtures'
import * as currentPlugin from '../src/index'

for (const name of ["relay","relay","relay","index","../index","../src/index"]) {
  fixtures.setPluginModule(name, currentPlugin)
}
