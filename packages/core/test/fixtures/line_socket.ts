const fixture = {}
import eventsModule from 'node:events'
import test_fixturesModule from '@tarakamail/test-fixtures'


const events = eventsModule
const fixtures = test_fixturesModule
const { stub } = fixtures.stub

class Socket extends events.EventEmitter {
    constructor(port, host) {
        super()
        this.port = port
        this.host = host
        this.setTimeout = stub()
        this.setKeepAlive = stub()
        this.destroy = stub()
        this.end = stub()
    }
}

fixture.Socket = Socket

fixture.connect = (port, host) => new Socket(port, host)

export default fixture
