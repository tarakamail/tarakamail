import fixtures from '@tarakamail/test-fixtures'
import * as currentPlugin from '../src/index'

for (const name of ["rcpt-postgresql","rcpt-postgresql","rcpt-postgresql","index","../index","../src/index"]) {
  fixtures.setPluginModule(name, currentPlugin)
}
