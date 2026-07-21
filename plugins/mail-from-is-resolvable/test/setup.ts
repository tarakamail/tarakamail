import fixtures from '@tarakamail/test-fixtures'
import * as currentPlugin from '../src/index'

for (const name of ["mail_from.is_resolvable","mail-from-is-resolvable","mail_from.is_resolvable","index","../index","../src/index"]) {
  fixtures.setPluginModule(name, currentPlugin)
}
