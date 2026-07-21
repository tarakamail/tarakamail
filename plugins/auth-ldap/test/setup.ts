import fixtures from '@tarakamail/test-fixtures'
import * as currentPlugin from '../src/index'

for (const name of ["auth-ldap","auth-ldap","auth-ldap","index","../index","../src/index"]) {
  fixtures.setPluginModule(name, currentPlugin)
}
