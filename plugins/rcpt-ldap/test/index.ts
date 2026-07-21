import { Address } from '@tarakamail/email-address'

import assert from 'assert'

import fixtures from '@tarakamail/test-fixtures'

const testState = {}

const _set_up = () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())

    testState.plugin = new fixtures.plugin('rcpt-ldap');

    // this no longer works as a standalone test
    // testState.plugin.inherits('rcpt_to.host_list_base');

    testState.plugin.in_host_list = function (domain) {
        const plugin = this;
        plugin.logdebug(`checking ${  domain  } in config/host_list`);
        if (plugin.host_list[domain]) {
            return true;
        }
        return false;
    }

    testState.plugin.cfg = {};
    testState.plugin.host_list = {};
    testState.connection = fixtures.connection.createConnection();
    testState.connection.transaction = {
        results: new fixtures.results(testState.connection),
        notes: {},
        rcpt_to: [new Address('test@test.com')]
    }

    done();

})

describe('in_host_list', function () {
    beforeEach(_set_up)

    it('miss', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        assert.equal(false, testState.plugin.in_host_list('test.com'));
        done()

}))
    it('hit', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        testState.plugin.host_list['test.com'] = true;
        assert.equal(true, testState.plugin.in_host_list('test.com'));
        done()

}))
})

describe('in_ldap_ini', function () {
    beforeEach(_set_up)

    it('miss', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        assert.equal(false, testState.plugin.in_ldap_ini('test.com'));
        done()

}))
    it('hit', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        testState.plugin.cfg['test.com'] = { server: 'foo.test.com' };
        assert.equal(true, testState.plugin.in_ldap_ini('test.com'));
        done()

}))
})

describe('ldap_rcpt', function () {
    beforeEach(_set_up)

    it('missing txn', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        // sometimes txn goes away, make sure it's handled
        const next = function (rc, msg) {
            assert.equal(undefined, rc);
            assert.equal(undefined, msg);
        };
        delete testState.connection.transaction;
        testState.plugin.ldap_rcpt(next, testState.connection, [new Address('test@test.com')]);
        assert.ok(true);
        done()

}))

    it('not in host_list or rcpt_to.ldap.ini', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        const next = function (rc, msg) {
            assert.equal(undefined, rc);
            assert.equal(undefined, msg);
            done()
        };
        testState.plugin.ldap_rcpt(next, testState.connection, [new Address('test@test.com')]);

}))

    it('in host_list', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        const next = function (rc, msg) {
            assert.equal('connecting', testState.connection.transaction.results.get('rcpt-ldap').msg[0]);
            done()
        }.bind(this);
        testState.plugin.host_list = { 'test.com': true };
        testState.plugin.ldap_rcpt(next, testState.connection, [new Address('test@test.com')]);

}))

    it('in rcpt_to.ldap.ini', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        const next = function (rc, msg) {
            assert.equal('connecting', testState.connection.transaction.results.get('rcpt-ldap').msg[0]);
            done()
        }.bind(this);
        testState.plugin.cfg['test.com'] = { server: 'ldap.test.com' };
        testState.plugin.ldap_rcpt(next, testState.connection, [new Address('test@test.com')]);

}))
    // TODO: detect a working LDAP server and test against it
})
