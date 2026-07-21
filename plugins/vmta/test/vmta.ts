import assert from 'assert'
import fixtures from '@tarakamail/test-fixtures'

const testState = {}
// node.js built-in modules

// npm modules

//Default config
var default_config = {
    main: {},
    mta1: { ip: "1.1.1.1", host: "host1" },
    mta2: { ip: "2.2.2.2", host: "host2" }
};

beforeEach(() => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    testState.plugin = new fixtures.plugin('index');
    testState.plugin.cfg = default_config;

    testState.connection = new fixtures.connection.createConnection();
    testState.connection.transaction = fixtures.transaction.createTransaction();

    done();  // if a test hangs, assure you called done()

}));

describe('VMTA plugin', function () {
    it('load', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        assert.ok(testState.plugin);
        done();

}));
});

/*var next = function () {
    test.equal(undefined, arguments[0]);
    test.done();
};*/

describe('VMTA config file', function () {
    it('loads "vmta.ini" from "config/vmta.ini"', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        testState.plugin.load_vmta_ini();

        assert.ok(testState.plugin.cfg);

        done();

}));

    it('Check availability of "x-vmta" inside Header', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        testState.connection.transaction.header.add('x-vmta', "vmta_test");

        assert.ok( testState.connection.transaction.header.headers['x-vmta'] );
        done();

}));

    it('Check availability of "mta1" inside Config file', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        assert.ok(testState.plugin.cfg.mta1);
        done();

}));
    //console.log(testState.plugin.localAddresses());

});
