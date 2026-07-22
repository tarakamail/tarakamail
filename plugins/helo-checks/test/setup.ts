import fixtures from '@tarakamail/test-fixtures'
import * as currentPlugin from '../src/index'

for (const name of ["helo.checks", "helo-checks", "helo.checks", "index", "../index", "../src/index"]) {
  fixtures.setPluginModule(name, currentPlugin)
}
