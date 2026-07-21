import fixtures from '@tarakamail/test-fixtures'
import * as currentPlugin from '../src/index'

fixtures.setPluginModule("redis", currentPlugin)
fixtures.setPluginModule("index", currentPlugin)
