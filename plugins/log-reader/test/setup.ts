import fixtures from '@tarakamail/test-fixtures'
import * as currentPlugin from '../src/index'

for (const name of ["log-reader","log-reader","log-reader","index","../index","../src/index"]) {
  fixtures.setPluginModule(name, currentPlugin)
}
