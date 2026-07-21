import fixtures from '@tarakamail/test-fixtures'
import * as currentPlugin from '../src/index'

for (const name of ["qmail-deliverable","qmail-deliverable","qmail-deliverable","index","../index","../src/index"]) {
  fixtures.setPluginModule(name, currentPlugin)
}
