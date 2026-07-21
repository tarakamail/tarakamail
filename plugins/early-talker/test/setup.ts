import fixtures from '@tarakamail/test-fixtures'
import * as currentPlugin from '../src/index'

for (const name of ["early_talker","early-talker","early_talker","index","../index","../src/index"]) {
  fixtures.setPluginModule(name, currentPlugin)
}
