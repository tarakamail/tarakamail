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
    testState.plugin = new fixtures.plugin('milter');
    done();  // if a test hangs, assure you called done()

}));

describe('milter', function () {
    it('loads', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        assert.ok(testState.plugin);
        done();

}));
});

describe('load_milter_ini', function () {
    it('loads milter.ini from config/milter.ini', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        testState.plugin.load_milter_ini();
        assert.ok(testState.plugin.cfg);
        done();

}));

    it('initializes enabled boolean', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        testState.plugin.load_milter_ini();
        assert.equal(testState.plugin.cfg.main.enabled, true, testState.plugin.cfg);
        done();

}));
});
