import fixtures from '@tarakamail/test-fixtures'
import * as currentPlugin from '../src/index'

fixtures.setPluginModule("queue/smtp_forward", currentPlugin)
