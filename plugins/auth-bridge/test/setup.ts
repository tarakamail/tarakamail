import fixtures from '@tarakamail/test-fixtures'
import * as currentPlugin from '../src/index'
import * as parent0 from '@tarakamail/plugin-auth-proxy'
import * as parent1 from '@tarakamail/plugin-auth-base'

fixtures.setPluginModule("auth/auth_proxy", parent0)
fixtures.setPluginModule("auth/auth_base", parent1)
fixtures.setPluginModule("auth/auth_bridge", currentPlugin)
