import fixtures from '@tarakamail/test-fixtures'
import * as currentPlugin from '../src/index'

for (const name of ["auth-imap","auth-imap","auth-imap","index","../index","../src/index"]) {
  fixtures.setPluginModule(name, currentPlugin)
}
