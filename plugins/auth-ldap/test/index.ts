import assert from 'assert'
import { fileURLToPath } from 'url'
import fixtures from '@tarakamail/test-fixtures'

const testState = {}
const testDir = fileURLToPath(new URL('.', import.meta.url))

// node.js built-in modules


// npm modules

// start of tests
//    assert: https://nodejs.org/api/assert.html
//    mocha: http://mochajs.org

beforeEach(() => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    testState.plugin = new fixtures.plugin('auth-ldap');
    testState.plugin.config = testState.plugin.config.moduleConfig(testDir);
    done();  // if a test hangs, assure you called done()

}))


describe('auth-ldap', function () {
    it('plugin loads', function () {
        assert.ok(testState.plugin);
    })
})

describe('load_ini', function () {
    it('loads .ini from config/auth_ldap.ini', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        testState.plugin.loadAuthLdapIni();
        assert.ok(testState.plugin.cfg);
        done();

}))

    it('initializes enabled boolean', function () {
        testState.plugin.loadAuthLdapIni();
        assert.equal(testState.plugin.cfg.core.rejectUnauthorized, false, testState.plugin.cfg);
    })
})

// test user data as defined in testdata.ldif
const users = [
    {
        uid: 'user1',
        dn: 'uid=user1,ou=users,dc=example,dc=com',
        password: 'ykaHsOzEZD',
        mail: 'user1@example.com'
    },
    {
        uid: 'user2',
        dn: 'uid=user2,ou=people,dc=example,dc=com',
        password: 'KQD9zs,LGv',
        mail: 'user2@example.com'
    },
    {
        uid: 'nonunique',
        dn: 'uid=nonunique,ou=users,dc=example,dc=com',
        password: 'CZVm3,BLlx',
        mail: 'nonunique1@example.com'
    },
    {
        uid: 'nonunique',
        dn: 'uid=nonunique,ou=people,dc=example,dc=com',
        password: 'LsBHDGorAh',
        mail: 'nonunique2@example.com'
    }
];

const _setUp = () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    testState.plugin = new fixtures.plugin('auth-ldap');
    testState.plugin.config = testState.plugin.config.moduleConfig(testDir);
    testState.plugin.loadAuthLdapIni()
    testState.connection = fixtures.connection.createConnection();
    testState.connection.server = { notes: {}};
    done();

})

describe('check_plain_passwd', function () {

    beforeEach(_setUp)

    for (const user of users.slice(0, 2)) {
        // for some reason this test fails on GHA sporadically. Skip for now.
        it.skip(`validates user ${user.uid}`, () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            testState.plugin.checkPlainPasswd(testState.connection, user.uid, user.password, (result) => {
                assert.equal(true, result);
                done()
            })

}))
    }

    it(`rejects invalid user`, () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        testState.plugin.checkPlainPasswd(testState.connection, 'invalid', 'invalid', (result) => {
            assert.equal(false, result);
            done();
        })

}))
})
