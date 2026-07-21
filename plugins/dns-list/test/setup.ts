import fixtures from '@tarakamail/test-fixtures'
import * as currentPlugin from '../src/index'

for (const name of ["dns-list","dns-list","dns-list","index","../index","../src/index"]) {
  fixtures.setPluginModule(name, currentPlugin)
}
