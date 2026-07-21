import fixtures from '@tarakamail/test-fixtures'
import * as currentPlugin from '../src/index'
import * as parent0 from '@tarakamail/plugin-auth-base'

fixtures.setPluginModule("auth/auth_base", parent0)
fixtures.setPluginModule("auth/auth_vpopmaild", currentPlugin)
