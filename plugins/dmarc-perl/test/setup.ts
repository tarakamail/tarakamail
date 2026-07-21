import fixtures from '@tarakamail/test-fixtures'
import * as currentPlugin from '../src/index'

for (const name of ["dmarc-perl","dmarc-perl","dmarc-perl","index","../index","../src/index"]) {
  fixtures.setPluginModule(name, currentPlugin)
}
