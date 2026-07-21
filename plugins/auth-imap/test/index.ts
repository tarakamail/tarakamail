import assert from 'assert'
import fixtures from '@tarakamail/test-fixtures'

const testState = {}

// node.js built-in modules

// npm modules

// start of tests
//    assert: https://nodejs.org/api/assert.html
//    mocha: http://mochajs.org

beforeEach(() => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    testState.plugin = new fixtures.plugin('index');
    done();  // if a test hangs, assure you called done()

}));

describe('auth-imap', function () {
    it('loads', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        assert.ok(testState.plugin);
        done();

}));
});

describe('load_imap_ini', function () {
    it('loads config/auth_imap.ini', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        testState.plugin.load_imap_ini();
        assert.ok(testState.plugin.cfg);
        done();

}));
});
