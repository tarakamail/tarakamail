import { Address } from '@tarakamail/email-address'

import assert from 'assert'

import fixtures from '@tarakamail/test-fixtures'

const testState = {}

const _setUp = () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())

    testState.plugin = new fixtures.plugin('rcpt-ldap');

    // this no longer works as a standalone test
    // testState.plugin.inherits('rcpt_to.host_list_base');

    testState.plugin.inHostList = function (domain) {
        const plugin = this;
        plugin.logdebug(`checking ${  domain  } in config/host_list`);
        if (plugin.hostList[domain]) {
            return true;
        }
        return false;
    }

    testState.plugin.cfg = {};
    testState.plugin.hostList = {};
    testState.connection = fixtures.connection.createConnection();
    testState.connection.transaction = {
        results: new fixtures.results(testState.connection),
        notes: {},
        rcptTo: [new Address('test@test.com')]
    }

    done();

})

describe('in_host_list', function () {
    beforeEach(_setUp)

    it('miss', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        assert.equal(false, testState.plugin.inHostList('test.com'));
        done()

}))
    it('hit', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        testState.plugin.hostList['test.com'] = true;
        assert.equal(true, testState.plugin.inHostList('test.com'));
        done()

}))
})

describe('in_ldap_ini', function () {
    beforeEach(_setUp)

    it('miss', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        assert.equal(false, testState.plugin.inLdapIni('test.com'));
        done()

}))
    it('hit', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        testState.plugin.cfg['test.com'] = { server: 'foo.test.com' };
        assert.equal(true, testState.plugin.inLdapIni('test.com'));
        done()

}))
})

describe('ldap_rcpt', function () {
    beforeEach(_setUp)

    it('missing txn', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        // sometimes txn goes away, make sure it's handled
        const next = function (rc, msg) {
            assert.equal(undefined, rc);
            assert.equal(undefined, msg);
        };
        delete testState.connection.transaction;
        testState.plugin.ldapRcpt(next, testState.connection, [new Address('test@test.com')]);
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
        testState.plugin.ldapRcpt(next, testState.connection, [new Address('test@test.com')]);

}))

    it('in host_list', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        const next = function (rc, msg) {
            assert.equal('connecting', testState.connection.transaction.results.get('rcpt-ldap').msg[0]);
            done()
        }.bind(this);
        testState.plugin.hostList = { 'test.com': true };
        testState.plugin.ldapRcpt(next, testState.connection, [new Address('test@test.com')]);

}))

    it('in rcpt_to.ldap.ini', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        const next = function (rc, msg) {
            assert.equal('connecting', testState.connection.transaction.results.get('rcpt-ldap').msg[0]);
            done()
        }.bind(this);
        testState.plugin.cfg['test.com'] = { server: 'ldap.test.com' };
        testState.plugin.ldapRcpt(next, testState.connection, [new Address('test@test.com')]);

}))
    // TODO: detect a working LDAP server and test against it
})
