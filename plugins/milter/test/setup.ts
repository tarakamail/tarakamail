import fixtures from '@tarakamail/test-fixtures'
import * as currentPlugin from '../src/index'

for (const name of ["milter","milter","milter","index","../index","../src/index"]) {
  fixtures.setPluginModule(name, currentPlugin)
}
