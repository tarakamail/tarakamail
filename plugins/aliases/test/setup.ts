import fixtures from '@tarakamail/test-fixtures'
import * as currentPlugin from '../src/index'

for (const name of ["aliases","aliases","aliases","index","../index","../src/index"]) {
  fixtures.setPluginModule(name, currentPlugin)
}
