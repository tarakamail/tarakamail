import fixtures from '@tarakamail/test-fixtures'
import * as currentPlugin from '../src/index'

for (const name of ["rcpt_to-strip-tagging","rcpt-to-strip-tagging","rcpt_to-strip-tagging","index","../index","../src/index"]) {
  fixtures.setPluginModule(name, currentPlugin)
}
