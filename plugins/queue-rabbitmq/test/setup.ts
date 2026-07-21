import fixtures from '@tarakamail/test-fixtures'
import * as currentPlugin from '../src/index'

for (const name of ["queue-rabbitmq","rabbitmq","amqp","amqplib","index","../index","../src/index"]) {
  fixtures.setPluginModule(name, currentPlugin)
}
