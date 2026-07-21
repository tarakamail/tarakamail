import fixtures from '@tarakamail/test-fixtures'
import * as currentPlugin from '../src/index'

for (const name of ["messagesniffer","messagesniffer","messagesniffer","index","../index","../src/index"]) {
  fixtures.setPluginModule(name, currentPlugin)
}
