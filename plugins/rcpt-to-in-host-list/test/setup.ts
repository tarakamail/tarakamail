import fixtures from '@tarakamail/test-fixtures'
import * as currentPlugin from '../src/index'
import * as parent0 from '@tarakamail/plugin-rcpt-to-host-list-base'

fixtures.setPluginModule("rcpt_to.host_list_base", parent0)
fixtures.setPluginModule("rcpt_to.in_host_list", currentPlugin)
