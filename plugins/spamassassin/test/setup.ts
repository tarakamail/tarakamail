import fixtures from '@tarakamail/test-fixtures'
import * as currentPlugin from '../src/index'

for (const name of ["spamassassin","spamassassin","spamassassin","index","../index","../src/index"]) {
  fixtures.setPluginModule(name, currentPlugin)
}
