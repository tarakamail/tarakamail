import fixtures from '@tarakamail/test-fixtures'
import * as currentPlugin from '../src/index'

for (const name of ["outbound-rate-limit","outbound-rate-limit","outbound-rate-limit","index","../index","../src/index"]) {
  fixtures.setPluginModule(name, currentPlugin)
}
